import type { Config } from '@netlify/functions';
import { manejar } from '../../server/router.js';

export default (req: Request) => manejar(req);

export const config: Config = { path: '/api/*' };
