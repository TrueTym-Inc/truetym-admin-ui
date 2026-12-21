import {
  BlockedUserListResponse,
  BlockStatus,
  BlockType,
  CreateBlockedUserPayload,
} from '@/types/blocked-user';
import { getHeaders } from '@/lib/api';
import { API_BASE_URL } from '@/lib/endpoint';
import { patchJson } from '@/lib/http-client';

export interface BlockedUserFilters {
  search: string;
  type: BlockType | '';
  status: BlockStatus | '';
}

/** Parses the API envelope and throws the server's own message on failure. */
async function readResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.succeeded) {
    const message = Array.isArray(body?.message) ? body.message[0] : body?.message;
    throw new Error(message || `API returned ${response.status}`);
  }
  return body as T;
}

export async function fetchBlockedUsers(
  pageNumber: number,
  pageSize: number,
  filters: BlockedUserFilters,
): Promise<BlockedUserListResponse> {
  const params = new URLSearchParams({
    pageNumber: String(pageNumber),
    pageSize: String(pageSize),
  });
  // Empty filters are left out: the API validates type / status against a fixed list
  if (filters.search.trim()) params.set('search', filters.search.trim());
  if (filters.type) params.set('type', filters.type);
  if (filters.status) params.set('status', filters.status);

  const response = await fetch(`${API_BASE_URL}/blocked-users?${params.toString()}`, {
    method: 'GET',
    headers: getHeaders(),
  });
  return readResponse<BlockedUserListResponse>(response);
}

export async function blockUser(payload: CreateBlockedUserPayload): Promise<void> {
  const headers = new Headers(getHeaders());
  headers.set('Content-Type', 'application/json');

  const response = await fetch(`${API_BASE_URL}/blocked-users`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  await readResponse(response);
}

export const unblockUser = (id: number) => patchJson(`/blocked-users/${id}/unblock`, {});
