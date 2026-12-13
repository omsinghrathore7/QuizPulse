declare module 'disposable-email-domains' {
  const domains: string[];
  export default domains;
}

declare module 'officeparser' {
  export function parseOfficeAsync(
    file: string | Buffer,
    config?: Record<string, unknown>
  ): Promise<string>;
}
