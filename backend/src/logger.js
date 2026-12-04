import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'info'),
  redact: {
    paths: [
      'req.headers.authorization',
      'token',
      'otp',
      'ownerPin',
      'password',
      'databaseUrl',
    ],
    remove: true,
  },
  base: { service: 'soundbox-backend' },
});
