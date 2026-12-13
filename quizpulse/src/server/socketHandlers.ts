import { Server as SocketIOServer, Socket } from 'socket.io';
import { extractTokenFromCookieHeader, verifyAuthToken } from '../lib/jwt';
import { gameManager } from './gameManager';

export function registerSocketHandlers(io: SocketIOServer): void {
  gameManager.attachIO(io);

  io.on('connection', (socket: Socket) => {
    /**
     * Host registers/re-syncs to a live session room
     */
    socket.on(
      'host_join',
      async (
        payload: { sessionId: string; authToken?: string },
        ack?: (res: { ok: boolean; error?: string; data?: unknown }) => void
      ) => {
        try {
          const cookieToken = extractTokenFromCookieHeader(
            socket.handshake.headers.cookie
          );
          const candidateToken = cookieToken || payload.authToken || '';
          const auth = candidateToken ? await verifyAuthToken(candidateToken) : null;
          if (!auth) {
            ack?.({ ok: false, error: 'Host authentication required.' });
            return;
          }

          const room = await gameManager.ensureRoomBySession(payload.sessionId);
          if (!room) {
            ack?.({ ok: false, error: 'Live session not found or already ended.' });
            return;
          }

          if (room.hostId !== auth.userId && auth.role !== 'admin') {
            ack?.({ ok: false, error: 'You do not own this game session.' });
            return;
          }

          room.hostSocketId = socket.id;
          socket.join(`room:${room.pin}`);
          socket.join(`host:${room.sessionId}`);

          const sync = gameManager.buildHostSyncPayload(room);
          socket.emit('host_sync', sync);
          ack?.({ ok: true, data: sync });
        } catch (err) {
          console.error('host_join error:', err);
          ack?.({ ok: false, error: 'Failed to join host room.' });
        }
      }
    );

    /**
     * Player joins or reconnects to a room via 6-digit Game PIN
     */
    socket.on(
      'join_room',
      async (
        payload: {
          pin: string;
          nickname?: string;
          avatar?: string;
          playerToken?: string;
        },
        ack?: (res: { ok: boolean; error?: string; data?: unknown }) => void
      ) => {
        try {
          const room = await gameManager.ensureRoomByPin(payload.pin || '');
          if (!room) {
            ack?.({
              ok: false,
              error: 'No active game found with that PIN. Double-check and try again!',
            });
            return;
          }

          const result = gameManager.joinOrReconnectPlayer(room, socket.id, {
            nickname: payload.nickname,
            avatar: payload.avatar,
            playerToken: payload.playerToken,
          });

          if (!result.player) {
            ack?.({ ok: false, error: result.error || 'Could not join game.' });
            return;
          }

          socket.join(`room:${room.pin}`);

          const playerSync = gameManager.buildPlayerSyncPayload(room, result.player);
          socket.emit('player_sync', playerSync);

          // Notify host & lobby of updated player roster
          io.to(`room:${room.pin}`).emit('lobby_update', {
            players: gameManager.getRankedPlayers(room),
          });

          ack?.({ ok: true, data: playerSync });
        } catch (err) {
          console.error('join_room error:', err);
          ack?.({ ok: false, error: 'Failed to join room.' });
        }
      }
    );

    /**
     * Host kicks a player from the lobby
     */
    socket.on(
      'kick_player',
      (payload: { sessionId: string; playerToken: string }) => {
        const room = gameManager.getRoomBySession(payload.sessionId);
        if (!room || room.hostSocketId !== socket.id) return;

        const kickedSocketId = gameManager.kickPlayer(room, payload.playerToken);
        if (kickedSocketId) {
          io.to(kickedSocketId).emit('kicked_from_game', {
            reason: 'The host removed you from the lobby.',
          });
        }

        io.to(`room:${room.pin}`).emit('lobby_update', {
          players: gameManager.getRankedPlayers(room),
        });
      }
    );

    /**
     * Host starts the game from the lobby
     */
    socket.on(
      'start_game',
      (
        payload: { sessionId: string },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const room = gameManager.getRoomBySession(payload.sessionId);
        if (!room || room.hostSocketId !== socket.id) {
          ack?.({ ok: false, error: 'Unauthorized or room not found.' });
          return;
        }
        const res = gameManager.startGame(room);
        ack?.(res);
      }
    );

    /**
     * Player submits an answer to the active question
     */
    socket.on(
      'submit_answer',
      (
        payload: {
          pin: string;
          playerToken: string;
          questionIndex: number;
          optionId: string;
        },
        ack?: (res: { ok: boolean; error?: string }) => void
      ) => {
        const room = gameManager.getRoomByPin(payload.pin);
        if (!room) {
          ack?.({ ok: false, error: 'Game room not found.' });
          return;
        }

        const res = gameManager.submitAnswer(
          room,
          payload.playerToken,
          payload.questionIndex,
          payload.optionId
        );

        if (res.ok) {
          socket.emit('answer_received', {
            questionIndex: payload.questionIndex,
            optionId: payload.optionId,
          });
        }
        ack?.(res);
      }
    );

    /**
     * Host ends current question early (time_up) or advances to leaderboard / next_question / podium
     */
    socket.on('time_up', (payload: { sessionId: string }) => {
      const room = gameManager.getRoomBySession(payload.sessionId);
      if (!room || room.hostSocketId !== socket.id) return;
      gameManager.endQuestion(room);
    });

    socket.on('toggle_pause_timer', (payload: { sessionId: string }) => {
      const room = gameManager.getRoomBySession(payload.sessionId);
      if (!room || room.hostSocketId !== socket.id) return;
      gameManager.togglePauseTimer(room);
    });

    socket.on(
      'add_time',
      (payload: { sessionId: string; extraSeconds?: number }) => {
        const room = gameManager.getRoomBySession(payload.sessionId);
        if (!room || room.hostSocketId !== socket.id) return;
        gameManager.addQuestionTime(room, payload.extraSeconds || 10);
      }
    );

    socket.on('next_question', async (payload: { sessionId: string }) => {
      const room = gameManager.getRoomBySession(payload.sessionId);
      if (!room || room.hostSocketId !== socket.id) return;
      await gameManager.advanceHostFlow(room);
    });

    socket.on('show_leaderboard', (payload: { sessionId: string }) => {
      const room = gameManager.getRoomBySession(payload.sessionId);
      if (!room || room.hostSocketId !== socket.id) return;
      gameManager.showLeaderboard(room);
    });

    socket.on('end_game_early', async (payload: { sessionId: string }) => {
      const room = gameManager.getRoomBySession(payload.sessionId);
      if (!room || room.hostSocketId !== socket.id) return;
      await gameManager.finishGame(room);
    });

    socket.on('game_over', async (payload: { sessionId: string }) => {
      const room = gameManager.getRoomBySession(payload.sessionId);
      if (!room || room.hostSocketId !== socket.id) return;
      await gameManager.finishGame(room);
    });

    socket.on('disconnect', () => {
      const affectedRoom = gameManager.markSocketDisconnected(socket.id);
      if (affectedRoom) {
        io.to(`room:${affectedRoom.pin}`).emit('lobby_update', {
          players: gameManager.getRankedPlayers(affectedRoom),
        });
      }
    });
  });
}
