// 노트에 넣는 이미지 업로드 (Supabase Storage)
// 파일은 note-images 버킷의 "<사용자 id>/<무작위 id>.<확장자>" 경로에 저장됩니다.
// 버킷은 공개(public)라서 주소를 아는 사람은 이미지를 볼 수 있지만, 주소는 추측할 수 없고
// 목록 조회는 막혀 있습니다. 올리기·지우기는 Storage 정책이 본인 폴더에만 허용합니다.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { getAccessToken, refreshSession, currentUserId } from './auth.js';

export const IMAGE_BUCKET = 'note-images';
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB (버킷 설정과 같게 유지)
// SVG는 스크립트를 담을 수 있어 받지 않음
export const IMAGE_TYPES = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

// 올리기 전에 검사. 문제가 있으면 사용자에게 보여 줄 문장으로 오류를 냄
export function checkImage(file) {
  if (!file || !IMAGE_TYPES[file.type]) {
    throw new Error('PNG, JPG, GIF, WEBP, AVIF 이미지만 올릴 수 있어요.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error(`이미지는 ${MAX_IMAGE_BYTES / 1024 / 1024}MB 이하만 올릴 수 있어요.`);
  }
}

export function imageObjectPath(userId, file, id = crypto.randomUUID()) {
  return `${userId}/${id}.${IMAGE_TYPES[file.type]}`;
}

export function imagePublicUrl(path) {
  return `${SUPABASE_URL}/storage/v1/object/public/${IMAGE_BUCKET}/${path}`;
}

// 이미지를 올리고, 노트에 넣을 영구 주소를 돌려줌
export async function uploadImage(file) {
  checkImage(file);
  const userId = currentUserId();
  if (!userId) throw new Error('로그인이 필요해요.');
  const path = imageObjectPath(userId, file);

  const send = async token => fetch(`${SUPABASE_URL}/storage/v1/object/${IMAGE_BUCKET}/${path}`, {
    method: 'POST',
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${token}`,
      'Content-Type': file.type,
      'x-upsert': 'false',
      // 같은 경로에 다른 파일이 올라가는 일이 없으므로 오래 캐시해도 됨
      'cache-control': 'max-age=31536000',
    },
    body: file,
  });

  let res = await send(await getAccessToken());
  if (res.status === 401) res = await send(await refreshSession());
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const msg = String(body.message || body.error || '');
    if (res.status === 413 || /too large|maximum allowed size/i.test(msg)) {
      throw new Error(`이미지는 ${MAX_IMAGE_BYTES / 1024 / 1024}MB 이하만 올릴 수 있어요.`);
    }
    if (/bucket not found/i.test(msg)) throw new Error('이미지 저장소가 아직 준비되지 않았어요.');
    throw new Error(`이미지를 올리지 못했어요. (${res.status}${msg ? ' ' + msg : ''})`);
  }
  return imagePublicUrl(path);
}
