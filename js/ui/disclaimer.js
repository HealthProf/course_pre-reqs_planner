// The unofficial-tool disclaimer: first-visit dialog, banner link and shared text.
// Bump DISCLAIMER_VERSION when the text changes so returning visitors see it again.

import { getAck, setAck } from '../state.js';
import { esc, formatDate } from './dom.js';

export const DISCLAIMER_VERSION = '1';

export function disclaimerPoints(compiled) {
  return [
    'Course Path Planner is an unofficial, student-built planning aid. It is not affiliated with, endorsed by, or maintained by Northern Arizona University.',
    `Course and degree information was compiled from the public NAU Academic Catalog (2026-2027)${compiled ? ` on ${formatDate(compiled)}` : ''}. It may be incomplete, out of date, or wrong.`,
    'Plans made here are estimates. They do not register you for classes and do not replace your official degree audit.',
    'Always review your plan with your academic advisor before you act on it.',
  ];
}

export const SHORT_NOTICE = 'Unofficial tool. Not affiliated with or endorsed by Northern Arizona University. Confirm every plan with your academic advisor.';

export function setupDisclaimer(getCompiled) {
  const dialog = document.getElementById('disclaimer');
  const body = document.getElementById('disclaimer-body');
  const fill = () => {
    body.innerHTML = `<ul>${disclaimerPoints(getCompiled()).map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
      <p>Your information stays in this browser. Nothing you enter is sent to a server.</p>`;
  };
  // The only way out is the acknowledgment button.
  dialog.addEventListener('cancel', (e) => {
    if (getAck() !== DISCLAIMER_VERSION) e.preventDefault();
  });
  document.getElementById('disclaimer-ack').addEventListener('click', () => {
    setAck(DISCLAIMER_VERSION);
    dialog.close();
  });
  const open = () => {
    fill();
    if (!dialog.open) dialog.showModal();
  };
  return {
    open,
    openIfNeeded() {
      if (getAck() !== DISCLAIMER_VERSION) open();
    },
  };
}
