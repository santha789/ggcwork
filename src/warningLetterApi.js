import { getJsonApi, postJsonApi } from './api';
import { getStoredToken } from './attendanceApi';

async function authHeaders() {
  const token = await getStoredToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Surat Peringatan (SP) milik karyawan yang sedang login. */
export async function getMyWarningLetters() {
  return getJsonApi('/api/v1/warning-letters', await authHeaders());
}

export async function acknowledgeWarningLetter(id) {
  return postJsonApi(`/api/v1/warning-letters/${id}/acknowledge`, {}, await authHeaders());
}
