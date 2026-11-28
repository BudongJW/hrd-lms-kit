/**
 * Screen protection: loads /assets/protect.js on every page while the module is on.
 * It blocks right-click, drag and text selection outside form fields, and the F12,
 * Ctrl+Shift+I/J/C, Ctrl+U and Ctrl+S shortcuts.
 *
 * This is a deterrent, not access control. Anything a browser renders can be read with
 * the browser's own menu, a view-source: URL or a proxy. Keep secrets on the server.
 * Turn it off per tenant in Admin > 기능 사용 설정 if staff need to copy text from screens.
 */
import { defineModule } from '../types';

export const PROTECT_SCRIPT = '/assets/protect.js?v=1';

export default defineModule({
  key: 'protect',
  label: '화면 보호',
  desc: '우클릭, 드래그, 개발자 도구 단축키 차단',
});
