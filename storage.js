// 노트에 넣는 이미지 (Supabase Storage, 비공개 버킷)
//
// - 파일은 note-images 버킷의 "<사용자 id>/<무작위 id>.<확장자>"에 저장되고,
//   Storage 정책이 본인 폴더만 올리기·읽기·지우기를 허용합니다.
// - 노트(DB)에는 실제 주소 대신 note-image://<경로> 참조를 저장합니다.
// - 화면에 보여 줄 때만 참조를 잠시(SIGNED_URL_SECONDS) 유효한 서명 주소로 바꾸고,
//   저장할 때 다시 참조로 되돌립니다. 주소가 밖으로 새도 시간이 지나면 열리지 않습니다.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { getAccessToken, refreshSession, currentUserId } from './auth.js';

export const IMAGE_BUCKET = 'note-images';
export const IMAGE_REF_PREFIX = 'note-image://';
export const SIGNED_URL_SECONDS = 60 * 60; // 1시간
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB (버킷 설정과 같게 유지)
// SVG는 스크립트를 담을 수 있어 받지 않음
export const IMAGE_TYPES = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

const PATH_RE = '[0-9a-f-]{36}/[0-9a-f-]{36}\\.(?:png|jpg|gif|webp|avif)';
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const REF_RE = new RegExp(`${escapeRe(IMAGE_REF_PREFIX)}(${PATH_RE})`, 'g');
const SIGNED_RE = new RegExp(
  `${escapeRe(SUPABASE_URL)}/storage/v1/object/sign/${IMAGE_BUCKET}/(${PATH_RE})\\?token=[^\\s)"'<>]+`, 'g');

// ─── 참조 ↔ 서명 주소 변환 (순수 함수) ───

// 서명 주소를 참조로 되돌림 (저장·내보내기·변경 비교용)
export function toImageRefs(md) {
  return (md || '').replace(SIGNED_RE, (_, path) => IMAGE_REF_PREFIX + path);
}

// 본문에 들어 있는 이미지 경로 목록 (중복 제거)
export function findImageRefs(md) {
  return [...new Set([...(md || '').matchAll(REF_RE)].map(m => m[1]))];
}

// 참조를 서명 주소로 바꿈. urls에 없는 경로는 참조 그대로 둠
export function applySignedUrls(md, urls) {
  return (md || '').replace(REF_RE, (ref, path) => urls.get(path) || ref);
}

// ─── 검사 ───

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

// ─── Storage 호출 ───

async function storageFetch(path, opts) {
  const send = token => fetch(`${SUPABASE_URL}/storage/v1/${path}`, {
    ...opts,
    headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${token}`, ...opts.headers },
  });
  let res = await send(await getAccessToken());
  if (res.status === 401) res = await send(await refreshSession());
  return res;
}

async function errorMessage(res) {
  const body = await res.json().catch(() => ({}));
  return String(body.message || body.error || '');
}

// 서명 주소 캐시: 경로 → { url, expiresAt(ms) }. 만료 10분 전부터는 새로 받음
const signedCache = new Map();
const cachedUrl = path => {
  const c = signedCache.get(path);
  return c && c.expiresAt - 10 * 60 * 1000 > Date.now() ? c.url : null;
};
export function clearSignedUrlCache() { signedCache.clear(); }

// 여러 경로의 서명 주소를 한 번에 받음. 결과: 경로 → 주소 (받지 못한 경로는 빠짐)
export async function signImagePaths(paths) {
  const urls = new Map();
  const missing = [];
  for (const p of paths) {
    const u = cachedUrl(p);
    if (u) urls.set(p, u); else missing.push(p);
  }
  if (!missing.length) return urls;

  const res = await storageFetch(`object/sign/${IMAGE_BUCKET}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: SIGNED_URL_SECONDS, paths: missing }),
  });
  if (!res.ok) {
    const msg = await errorMessage(res);
    throw new Error(`이미지를 불러오지 못했어요. (${res.status}${msg ? ' ' + msg : ''})`);
  }
  const expiresAt = Date.now() + SIGNED_URL_SECONDS * 1000;
  for (const item of (await res.json()) || []) {
    if (!item || item.error || !item.signedURL || !missing.includes(item.path)) continue;
    const url = `${SUPABASE_URL}/storage/v1${item.signedURL.startsWith('/') ? '' : '/'}${item.signedURL}`;
    signedCache.set(item.path, { url, expiresAt });
    urls.set(item.path, url);
  }
  return urls;
}

// 이미 받아 둔 서명 주소만으로 바꿈 (요청 없이 바로 끝남)
export function toCachedDisplayMarkdown(md) {
  const urls = new Map();
  for (const p of findImageRefs(md)) { const u = cachedUrl(p); if (u) urls.set(p, u); }
  return applySignedUrls(md, urls);
}

// 저장된 본문(참조) → 화면에 보여 줄 본문(서명 주소)
export async function toDisplayMarkdown(md) {
  const refs = findImageRefs(md);
  if (!refs.length) return md || '';
  return applySignedUrls(md, await signImagePaths(refs));
}

// 이미지를 올리고, 에디터에 넣을 서명 주소를 돌려줌 (저장될 때는 참조로 바뀜)
export async function uploadImage(file) {
  checkImage(file);
  const userId = currentUserId();
  if (!userId) throw new Error('로그인이 필요해요.');
  const path = imageObjectPath(userId, file);

  const res = await storageFetch(`object/${IMAGE_BUCKET}/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': file.type,
      'x-upsert': 'false',
      // 같은 경로에 다른 파일이 올라가는 일이 없으므로 오래 캐시해도 됨
      'cache-control': 'max-age=31536000',
    },
    body: file,
  });
  if (!res.ok) {
    const msg = await errorMessage(res);
    if (res.status === 413 || /too large|maximum allowed size/i.test(msg)) {
      throw new Error(`이미지는 ${MAX_IMAGE_BYTES / 1024 / 1024}MB 이하만 올릴 수 있어요.`);
    }
    if (/bucket not found/i.test(msg)) throw new Error('이미지 저장소가 아직 준비되지 않았어요.');
    throw new Error(`이미지를 올리지 못했어요. (${res.status}${msg ? ' ' + msg : ''})`);
  }
  const url = (await signImagePaths([path])).get(path);
  if (!url) throw new Error('이미지는 올렸지만 주소를 받지 못했어요.');
  return url;
}

// ─── 이미지 정리 ───

// 지운 노트들의 본문에만 있던 이미지 경로 (남은 노트 어디에도 쓰이지 않는 것만)
export function unusedImagePaths(removedContents, remainingContents) {
  const used = new Set(remainingContents.flatMap(findImageRefs));
  return [...new Set(removedContents.flatMap(findImageRefs))].filter(p => !used.has(p));
}

// 이미지 파일 삭제 — 저장소 정책상 본인 폴더의 파일만 지워짐
export async function deleteImages(paths) {
  const userId = currentUserId();
  const own = paths.filter(p => userId && p.startsWith(userId + '/'));
  if (!own.length) return 0;
  const res = await storageFetch(`object/${IMAGE_BUCKET}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: own }),
  });
  if (!res.ok) throw new Error(`이미지를 지우지 못했어요. (${res.status} ${await errorMessage(res)})`);
  own.forEach(p => signedCache.delete(p));
  return own.length;
}

// ─── 내보내기 ───

// 본문의 이미지를 내려받아, 마크다운의 이미지 주소를 zip 안의 상대 경로(images/파일명)로 바꿈
// 받지 못한 이미지는 원래 참조를 그대로 두고 failed로 셈
export async function prepareExport(md) {
  const refs = findImageRefs(md);
  if (!refs.length) return { markdown: md || '', images: [], failed: 0 };
  const urls = await signImagePaths(refs);
  const images = [];
  let markdown = md, failed = 0;
  for (const path of refs) {
    const name = 'images/' + path.split('/').pop();
    try {
      const url = urls.get(path);
      if (!url) throw new Error('no url');
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      images.push({ name, data: new Uint8Array(await res.arrayBuffer()) });
      markdown = markdown.split(IMAGE_REF_PREFIX + path).join(name);
    } catch (e) {
      console.error('이미지 내보내기 실패', path, e);
      failed++;
    }
  }
  return { markdown, images, failed };
}

// ─── 쓰이지 않는 이미지 정리 ───

// 내 폴더의 이미지 목록: [{ path, createdAt(ms) }]
export async function listMyImages() {
  const userId = currentUserId();
  if (!userId) return [];
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const res = await storageFetch(`object/list/${IMAGE_BUCKET}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: userId, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!res.ok) throw new Error(`이미지 목록을 받지 못했어요. (${res.status} ${await errorMessage(res)})`);
    const items = await res.json();
    for (const it of items) {
      if (!it.id) continue; // 폴더 항목
      out.push({ path: `${userId}/${it.name}`, createdAt: Date.parse(it.created_at) || 0 });
    }
    if (items.length < 1000) return out;
  }
}

// 어느 노트(휴지통 포함)에서도 쓰지 않고, 올린 지 graceMs가 지난 이미지 경로
// (막 올렸는데 아직 저장 전이거나 다른 기기에서 편집 중인 이미지를 지우지 않도록 여유를 둠)
export function findOrphanImages(objects, contents, now = Date.now(), graceMs = 3 * 24 * 60 * 60 * 1000) {
  const used = new Set(contents.flatMap(findImageRefs));
  return objects.filter(o => !used.has(o.path) && now - o.createdAt > graceMs).map(o => o.path);
}
