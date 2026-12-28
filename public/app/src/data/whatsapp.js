import { api } from '../lib/api.js';

// Talking to the app from WhatsApp (server/whatsapp.js). Everything goes
// through our server: the table is closed to the browser.
export const whatsappStatus = (hid) => api('/api/whatsapp/status?householdId=' + encodeURIComponent(hid));
export const whatsappCode = (hid) => api('/api/whatsapp/code', { method: 'POST', body: { householdId: hid } });
export const whatsappUnlink = (hid) => api('/api/whatsapp/link', { method: 'DELETE', body: { householdId: hid } });
