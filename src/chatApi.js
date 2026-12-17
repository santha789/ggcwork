import { getJsonApi, postJsonApi } from './api';
import { getStoredToken } from './attendanceApi';
import { uploadMultipart } from './mobileApi';

async function authHeaders() {
  const token = await getStoredToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function getChatRooms() {
  const h = await authHeaders();
  return getJsonApi('/api/v1/chat/rooms', h);
}

export async function getChatMessages(roomId, afterId = null, beforeId = null) {
  const params = [];
  if (afterId) params.push(`after_id=${afterId}`);
  if (beforeId) params.push(`before_id=${beforeId}`);
  const query = params.length ? `?${params.join('&')}` : '';
  const h = await authHeaders();
  return getJsonApi(`/api/v1/chat/rooms/${roomId}/messages${query}`, h);
}

export async function sendChatMessage(roomId, content, options = {}) {
  const { type = 'text', file = null, replyToId = null } = options;
  if (file?.uri) {
    const fields = { type: type || 'image' };
    if (content) fields.content = content;
    if (replyToId) fields.reply_to_id = replyToId;
    return uploadMultipart(`/api/v1/chat/rooms/${roomId}/send`, fields, { file });
  }
  const h = await authHeaders();
  const body = { type, content: content || '' };
  if (replyToId) body.reply_to_id = replyToId;
  return postJsonApi(`/api/v1/chat/rooms/${roomId}/send`, body, h);
}

export async function deleteChatMessage(messageId) {
  const h = await authHeaders();
  const { BASE } = require('./api');
  const res = await fetch(`${BASE}/api/v1/chat/messages/${messageId}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json', ...h },
  });
  return res.json();
}

export async function updateChatStatus(chatStatus) {
  const h = await authHeaders();
  return postJsonApi('/api/v1/chat/status', { chat_status: chatStatus }, h);
}

export async function markChatRead(roomId) {
  const h = await authHeaders();
  return postJsonApi(`/api/v1/chat/rooms/${roomId}/read`, {}, h);
}

export async function startPrivateChat(targetUserId) {
  const h = await authHeaders();
  return postJsonApi('/api/v1/chat/start', { target_user_id: targetUserId }, h);
}

export async function getChatUsers(query = '') {
  const q = query ? `?q=${encodeURIComponent(query)}` : '';
  const h = await authHeaders();
  return getJsonApi(`/api/v1/chat/users${q}`, h);
}

export async function getNotificationsSummary() {
  const h = await authHeaders();
  return getJsonApi('/api/v1/notifications/summary', h);
}
