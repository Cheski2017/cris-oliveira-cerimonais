// Public deployment addresses. No passwords or access keys belong in this file.
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
export const CLIENT_ORIGIN = local ? location.origin : 'https://cerimonialistacrisoliveira.com.br';
export const ADMIN_ORIGIN = local ? location.origin : 'https://cris-oliveira-cerimonais.pages.dev';
export const API_BASE = `${ADMIN_ORIGIN}/api/convidados`;
