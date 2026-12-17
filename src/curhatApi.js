import { BASE, getJsonApi, postJsonApi } from './api';
import { getStoredToken } from './attendanceApi';
import { buildFileFormPart } from './filePart';

async function authHeaders() {
  const token = await getStoredToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function getCurhatPosts({ filter = 'all', q = '', page = 1 } = {}) {
  const params = [`filter=${encodeURIComponent(filter)}`, `page=${page}`];
  if (q && q.trim()) params.push(`q=${encodeURIComponent(q.trim())}`);
  return getJsonApi(`/api/v1/curhat?${params.join('&')}`, await authHeaders());
}

export async function getCurhatPost(postId) {
  return getJsonApi(`/api/v1/curhat/${postId}`, await authHeaders());
}

export async function createCurhatPost({ content = '', type = 'text', isPinned = false, images = [] }) {
  const form = new FormData();
  if (content) form.append('content', content);
  form.append('type', type || 'text');
  if (isPinned) form.append('is_pinned', '1');

  for (let idx = 0; idx < (images || []).length; idx++) {
    const img = images[idx];
    if (!img?.uri) continue;
    const part = await buildFileFormPart({
      uri: img.uri,
      name: img.name || `curhat-${idx + 1}.jpg`,
      type: img.type || 'image/jpeg',
    });
    if (part) form.append('images[]', part);
  }

  const res = await fetch(`${BASE}/api/v1/curhat`, {
    method: 'POST',
    headers: { Accept: 'application/json', ...(await authHeaders()) },
    body: form,
  });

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
    throw new Error(json?.message || `Gagal memposting (${res.status}).`);
  }
  return json;
}

export async function toggleCurhatLike(postId) {
  return postJsonApi(`/api/v1/curhat/${postId}/like`, {}, await authHeaders());
}

export async function createCurhatComment(postId, content, parentId = null) {
  const body = { content };
  if (parentId) body.parent_id = parentId;
  return postJsonApi(`/api/v1/curhat/${postId}/comment`, body, await authHeaders());
}

export async function toggleCurhatPin(postId) {
  return postJsonApi(`/api/v1/curhat/${postId}/pin`, {}, await authHeaders());
}

async function apiDelete(path) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json', ...(await authHeaders()) },
  });
  let json = null;
  try {
    json = await res.json();
  } catch (e) {}
  if (!res.ok || json?.success === false) {
    throw new Error(json?.message || `Gagal menghapus (${res.status}).`);
  }
  return json;
}

export const deleteCurhatPost = (postId) => apiDelete(`/api/v1/curhat/${postId}`);
export const deleteCurhatComment = (commentId) => apiDelete(`/api/v1/curhat/comments/${commentId}`);
