// The tab's short Google session, as every *-view app keeps it (ARC-0009).
import {sessionStore} from './shared-session.js';
export const {restoreSession,saveSession,clearSession}=sessionStore('marketView.driveSession');
