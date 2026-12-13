export interface DefaultMediaItem {
  id: string;
  label: string;
  category: string;
  url: string;
}

export const DEFAULT_CLASSROOM_BG_URL = '/images/backgrounds/classroom-default.svg';

export const DEFAULT_QUESTION_IMAGES: DefaultMediaItem[] = [
  {
    id: 'science-lab',
    label: 'Chemistry & Lab Science',
    category: 'Science',
    url: '/images/questions/science-lab.svg',
  },
  {
    id: 'solar-system',
    label: 'Solar System & Space',
    category: 'Astronomy',
    url: '/images/questions/solar-system.svg',
  },
  {
    id: 'human-brain',
    label: 'Neuroscience & Biology',
    category: 'Biology',
    url: '/images/questions/human-brain.svg',
  },
  {
    id: 'world-map',
    label: 'World Map & Geography',
    category: 'Geography',
    url: '/images/questions/world-map.svg',
  },
  {
    id: 'coding-screen',
    label: 'Code & Computer Science',
    category: 'Technology',
    url: '/images/questions/coding-screen.svg',
  },
  {
    id: 'math-geometry',
    label: 'Geometry & Equations',
    category: 'Math',
    url: '/images/questions/math-geometry.svg',
  },
  {
    id: 'history-pillars',
    label: 'History & Civilization',
    category: 'History',
    url: '/images/questions/history-pillars.svg',
  },
  {
    id: 'trophy-spotlight',
    label: 'Quiz Show Spotlight',
    category: 'General',
    url: '/images/questions/trophy-spotlight.svg',
  },
];
