export type BlockType = 'IP' | 'PHONE';
export type BlockDuration = 'TEMPORARY' | 'PERMANENT';
export type BlockStatus = 'active' | 'expired' | 'unblocked';

export interface BlockedUser {
  id: number;
  block_type: BlockType;
  ip_address: string | null;
  dial_code: string | null;
  phone_number: string | null;
  duration_type: BlockDuration;
  ends_at: number | null; // epoch seconds, null = permanent
  status: BlockStatus;
  created_at: number;
}

export interface BlockedUserListResponse {
  succeeded: boolean;
  message: string[];
  totalItems: number;
  data: BlockedUser[];
}

export interface CreateBlockedUserPayload {
  block_type: BlockType;
  ip_address?: string;
  dial_code?: string;
  phone_number?: string;
  duration_type: BlockDuration;
  ends_at: number | null;
}
