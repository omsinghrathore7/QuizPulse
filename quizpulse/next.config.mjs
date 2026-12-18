/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ['pdf-parse', 'officeparser', 'nodemailer'],
};

export default nextConfig;
