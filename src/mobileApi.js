import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { BASE, cookieHeader, getJsonApi, postJsonApi, submitPage } from './api';
import { getStoredToken } from './attendanceApi';
import { buildFileFormPart } from './filePart';

async function authHeaders() {
  const token = await getStoredToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function firstError(json, fallback) {
  if (json?.message) return json.message;
  const errs = json?.errors;
  if (errs && typeof errs === 'object') {
    const v = Object.values(errs)[0];
    return Array.isArray(v) ? v[0] : String(v);
  }
  return fallback;
}

/** POST multipart (foto) ke API Sanctum. files: { field: { uri, name, type } } */
export async function uploadMultipart(path, fields = {}, files = {}) {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => {
    if (v !== undefined && v !== null) form.append(k, String(v));
  });
  for (const [k, f] of Object.entries(files)) {
    if (!f) continue;
    const part = await buildFileFormPart(f);
    if (part) form.append(k, part);
  }
  let res;
  try {
    res = await fetch(BASE + path, {
      method: 'POST',
      headers: { Accept: 'application/json', ...(await authHeaders()) },
      body: form,
    });
  } catch (e) {
    throw new Error('Upload gagal: ' + ((e && e.message) || 'koneksi bermasalah') + '. Periksa koneksi internet.');
  }
  let json = null;
  try {
    json = await res.json();
  } catch (e) {}
  if (res.status === 401) {
    const err = new Error('Sesi berakhir. Silakan login ulang.');
    err.unauthorized = true;
    throw err;
  }
  if (!res.ok || json?.success === false) {
    throw new Error(firstError(json, res.status === 413 ? 'Ukuran foto terlalu besar.' : 'Gagal mengirim data (' + res.status + ').'));
  }
  return json;
}

function safeName(name) {
  return String(name || 'file').replace(/[^\w.\- ]+/g, '_').slice(0, 80);
}

/**
 * Unduh file lalu buka lembar "Bagikan / Buka dengan".
 * auth: 'token' (API Sanctum) atau 'session' (rute web, pakai cookie login).
 */
export async function downloadAndShare(path, filename, mimeType, auth = 'token') {
  const headers = auth === 'session' ? { Cookie: cookieHeader() } : { ...(await authHeaders()), Accept: '*/*' };
  const target = FileSystem.cacheDirectory + Date.now() + '-' + safeName(filename);
  const res = await FileSystem.downloadAsync(BASE + path, target, { headers });
  if (res.status !== 200) {
    let msg = 'Gagal mengunduh file (' + res.status + ').';
    try {
      const txt = await FileSystem.readAsStringAsync(res.uri);
      const json = JSON.parse(txt);
      msg = firstError(json, msg);
    } catch (e) {}
    if (res.status === 403) msg = 'Anda tidak memiliki akses ke file ini.';
    if (res.status === 401 || res.status === 302) msg = 'Sesi berakhir. Silakan login ulang.';
    throw new Error(msg);
  }
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(res.uri, { mimeType, dialogTitle: filename });
  }
  return res.uri;
}

/**
 * Jalankan aksi lewat rute web HRM (approve, terbitkan surat, voucher) — logika & hak akses
 * sama persis dengan portal web. Hasil: { ok, message, errors }.
 */
export async function webAction(method, path, body) {
  const props = await submitPage(method, path, body || {}, { Referer: BASE + '/app/ack' });
  const errors = props?.errors || {};
  const errKeys = Object.keys(errors);
  if (errKeys.length) {
    const v = errors[errKeys[0]];
    return { ok: false, message: Array.isArray(v) ? v[0] : String(v), errors };
  }
  if (props?.flash?.error) return { ok: false, message: props.flash.error, errors: {} };
  return { ok: true, message: props?.flash?.success || 'Berhasil.', errors: {} };
}

// ---------------- Karyawan ----------------

export const submitLeave = (fields, document) =>
  uploadMultipart('/api/v1/leave', fields, document ? { document } : {});

export const uploadAvatar = (photo) => uploadMultipart('/api/v1/profile/avatar', {}, { avatar: photo });

export async function getMyContracts() {
  return getJsonApi('/api/v1/contracts', await authHeaders());
}

export async function getContractSignUrl(id) {
  const json = await postJsonApi(`/api/v1/contracts/${id}/sign-url`, {}, await authHeaders());
  if (!json?.success) throw new Error(json?.message || 'Gagal membuka halaman tanda tangan.');
  return json.url;
}

export const downloadContractPdf = (c) =>
  downloadAndShare(`/api/v1/contracts/${c.id}/pdf`, `Kontrak ${c.contract_number}.pdf`, 'application/pdf', 'token');

// ---------------- Mode HR ----------------

/** Menu HR hanya boleh diakses oleh role Superadmin (admin/superadmin), HR, dan IT. */
export function canAccessHrMenu(user) {
  if (!user) return false;
  if (typeof user.is_hr_mode === 'boolean') return user.is_hr_mode;
  const roles = [
    ...(Array.isArray(user.roles) ? user.roles : []),
    ...(user.role ? [user.role] : []),
  ].map((r) => String(r).toLowerCase());
  return roles.some((r) => ['admin', 'superadmin', 'hr', 'it'].includes(r));
}

/** Akun PKL / Magang / Intern hanya boleh membuka menu terbatas. */
export function isPklOrMagang(user) {
  if (!user) return false;
  if (typeof user.is_pkl_magang === 'boolean') return user.is_pkl_magang;
  const roles = [
    ...(Array.isArray(user.roles) ? user.roles : []),
    ...(user.role ? [user.role] : []),
  ].map((r) => String(r).toLowerCase());
  return roles.some((r) => ['pkl', 'magang', 'intern'].includes(r));
}

async function hrGet(path) {
  const json = await getJsonApi('/api/v1/hr' + path, await authHeaders());
  if (!json || json.success !== true) {
    throw new Error(json?.message || 'Gagal memuat data.');
  }
  return json;
}

export const hrSummary = () => hrGet('/summary');
export const hrLeaves = (status = 'pending', page = 1) => hrGet(`/leaves?status=${status}&page=${page}`);
export const hrShiftExchanges = (status = 'pending', page = 1) => hrGet(`/shift-exchanges?status=${status}&page=${page}`);
export const hrEmployees = (search = '', includeInactive = false) =>
  hrGet(`/employees?search=${encodeURIComponent(search)}${includeInactive ? '&include_inactive=1' : ''}`);
export const hrOptions = () => hrGet('/options');
export const hrPayrolls = (month, year, search = '') =>
  hrGet(`/payrolls?month=${month}&year=${year}&search=${encodeURIComponent(search)}`);
export const hrDocuments = () => hrGet('/documents');

export const approveLeave = (id, status, notes) => webAction('POST', `/leave/${id}/status`, { status, notes: notes || '' });
export const approveShiftExchange = (id) => webAction('POST', `/shift-exchanges/${id}/approve`, {});
export const rejectShiftExchange = (id, reason) => webAction('POST', `/shift-exchanges/${id}/reject`, { reason });
export const createVoucher = (data) => webAction('POST', '/expense-vouchers', data);
export const createExperienceLetter = (data) => webAction('POST', '/experience-letters', data);
export const createWarningLetter = (data) => webAction('POST', '/warning-letters', data);

export const leaveDocumentPath = (id) => `/api/v1/leave/${id}/document`;
export const downloadLeaveDocument = (l) =>
  downloadAndShare(leaveDocumentPath(l.id), `Lampiran ${l.leave_number || l.id}.jpg`, 'image/*', 'token');

export const downloadXlsx = (path, filename) =>
  downloadAndShare(path, filename, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'session');
export const downloadPdfWeb = (path, filename) => downloadAndShare(path, filename, 'application/pdf', 'session');
