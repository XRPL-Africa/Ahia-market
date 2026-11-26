import morgan from 'morgan';
import { httpLogStream } from '../config/logger.js';

// Never log bodies or query strings that could carry tokens.
morgan.token('path', (req) => req.originalUrl.split('?')[0]);

export const requestLogger = morgan(
  ':remote-addr :method :path :status :res[content-length] - :response-time ms',
  { stream: httpLogStream },
);
