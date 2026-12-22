import 'codicon.css';
import './styles.css';
import './ui/tokens.css';
import './ui/frame.css';
import './ui/composer.css';
import './ui/start.css';
import './ui/conversation.css';
import './ui/states.css';
import './ui/changes.css';
import './ui/pages.css';

import { render } from 'preact';

import type { HostMessage } from '../shared/protocol';
import { App } from './App';
import { currentPage, flushState, handleHostMessage, post } from './store';

window.addEventListener('message', (event: MessageEvent<HostMessage>) => handleHostMessage(event.data));
const root = document.getElementById('app');
if (root) render(<App />, root);
post({ type: 'ready' });
// A page open before a reload asks for its data again.
const page = currentPage();
if (page !== 'chat') post({ type: 'page', page });
window.addEventListener('pagehide', flushState);
document.addEventListener('visibilitychange', flushState);
