import { createHash, createHmac } from 'node:crypto';
import { TranslationError, type TranslationLocale, type TranslationIssue } from '@yotrip/contracts';
import { config } from './config.js';

const service = 'mps';
const host = `${service}.tencentcloudapi.com`;
const contentType = 'application/json; charset=utf-8';
const action = 'TextTranslation';
const algorithm = 'TC3-HMAC-SHA256';
const signedHeaders = 'content-type;host;x-tc-action';

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const hmac = (key: string | Buffer, text: string) => createHmac('sha256', key).update(text).digest();

export function mpsConfigured() {
  return Boolean(config.mps.secretId && config.mps.secretKey);
}

export class MpsError extends TranslationError {
  constructor(readonly code: string, issue: TranslationIssue = 'service', readonly backoffSeconds = 0) {
    super(issue);
  }
}

function providerError(code: string) {
  if (/^(?:RequestLimitExceeded|LimitExceeded)(?:\.|$)/.test(code)) return new MpsError(code, 'quota', 60);
  if (/^(?:AuthFailure|UnauthorizedOperation)(?:\.|$)/.test(code) ||
      ['ResourceNotFound.UserUnregister','InvalidParameterValue.UserUnRegister','FailedOperation.UserArrears'].includes(code)) {
    return new MpsError(code, 'service', 3600);
  }
  return new MpsError(code);
}

export async function translateMpsChunk(text: string, target: TranslationLocale, parentSignal: AbortSignal): Promise<string> {
  if (!mpsConfigured()) throw new MpsError('MPS_NOT_CONFIGURED', 'service', 3600);
  const {secretId, secretKey} = config.mps;
  const body = JSON.stringify({SourceText:text, Source:'auto', Target:target});
  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const scope = `${date}/${service}/tc3_request`;
  const canonicalHeaders = `content-type:${contentType}\nhost:${host}\nx-tc-action:${action.toLowerCase()}\n`;
  const canonicalRequest = `POST\n/\n\n${canonicalHeaders}\n${signedHeaders}\n${sha256(body)}`;
  const stringToSign = `${algorithm}\n${timestamp}\n${scope}\n${sha256(canonicalRequest)}`;
  const signingKey = hmac(hmac(hmac(`TC3${secretKey}`, date), service), 'tc3_request');
  const signature = hmac(signingKey, stringToSign).toString('hex');

  const signal = AbortSignal.any([parentSignal, AbortSignal.timeout(10_000)]);
  let response: Response;
  try {
    response = await fetch(`https://${host}/`, {method:'POST', body, signal, redirect:'error', headers:{
      'Content-Type':contentType,
      'X-TC-Action':action,
      'X-TC-Version':'2019-06-12',
      'X-TC-Timestamp':String(timestamp),
      Authorization:`${algorithm} Credential=${secretId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    }});
  } catch {
    throw new TranslationError(signal.aborted ? 'timeout' : 'network');
  }
  if (response.status === 429) throw new MpsError('HTTP_429', 'quota', 60);
  if (!response.ok) throw new MpsError(`HTTP_${response.status}`);
  const payload = await response.json().catch(() => {
    throw new TranslationError(signal.aborted ? 'timeout' : 'service');
  }) as {Response?: {Error?: {Code?: unknown}; Source?: string; Target?: string; TargetText?: unknown}};
  const result = payload?.Response;
  if (result?.Error) {
    const code = result.Error.Code;
    throw providerError(typeof code === 'string' && /^[\w.]{1,100}$/.test(code) ? code : 'INVALID_RESPONSE');
  }
  if (result?.Target && result.Target !== target) throw new MpsError('INVALID_RESPONSE');
  if (target !== 'zh-TW' && (result?.Source === target || (target === 'zh' && result?.Source === 'zh-TW'))) return text;
  if (target === 'zh-TW' && result?.Source === target && !result.TargetText) return text;
  if (typeof result?.TargetText !== 'string' || !result.TargetText.trim()) throw new MpsError('INVALID_RESPONSE');
  return result.TargetText.trim();
}
