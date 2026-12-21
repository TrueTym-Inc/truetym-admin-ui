'use client';

import React, { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  ChevronLeft,
  ChevronRight,
  Globe,
  Phone,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';

import {
  BlockDuration,
  BlockedUser,
  BlockStatus,
  BlockType,
  CreateBlockedUserPayload,
} from '@/types/blocked-user';
import { BlockedUserFilters, blockUser, fetchBlockedUsers, unblockUser } from '@/lib/blocked-user';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import CountryCodeSelect from '@/components/common/CountryCodeSelect';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DEFAULT_COUNTRY_CODE = '+91';

// Keep in sync with the <thead> (used for colSpan)
const TABLE_COLUMN_COUNT = 7;

const TYPE_OPTIONS: { value: BlockType; label: string }[] = [
  { value: 'IP', label: 'IP address' },
  { value: 'PHONE', label: 'Number' },
];

const DURATION_OPTIONS: { value: BlockDuration; label: string }[] = [
  { value: 'TEMPORARY', label: 'Temporary' },
  { value: 'PERMANENT', label: 'Permanent' },
];

const STATUS_META: Record<BlockStatus, { label: string; className: string }> = {
  active: { label: 'Blocked', className: 'bg-red-50 text-red-700 ring-red-600/20' },
  expired: { label: 'Expired', className: 'bg-amber-50 text-amber-700 ring-amber-600/20' },
  unblocked: { label: 'Unblocked', className: 'bg-gray-100 text-black ring-gray-400/20' },
};

const TH =
  'sticky top-0 z-10 border-b border-gray-200 bg-gray-50 px-3 py-2.5 text-left text-[11px] font-semibold tracking-wide whitespace-nowrap text-black uppercase';
const TD = 'border-b border-gray-100 px-3 py-2.5 align-middle text-sm whitespace-nowrap text-black';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const fmtDate = (epochSeconds: number | null): string =>
  epochSeconds
    ? new Date(epochSeconds * 1000).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '—';

/** Today as YYYY-MM-DD in the admin's own timezone. */
const todayInputValue = (): string => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** The block runs through the whole of the selected day. */
const endOfDayEpoch = (date: string): number =>
  Math.floor(new Date(`${date}T23:59:59`).getTime() / 1000);

const blockedValue = (row: BlockedUser): string =>
  row.block_type === 'IP'
    ? (row.ip_address ?? '—')
    : `${row.dial_code ?? ''} ${row.phone_number ?? ''}`.trim();

// ---------------------------------------------------------------------------
// RadioRow
// ---------------------------------------------------------------------------

interface RadioRowProps<T extends string> {
  legend: string;
  name: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}

function RadioRow<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
}: Readonly<RadioRowProps<T>>) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium text-black">{legend}</legend>
      <div className="flex gap-6">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex cursor-pointer items-center gap-2 text-sm text-black"
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="h-4 w-4 accent-teal-600"
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// ---------------------------------------------------------------------------
// BlockUserDialog — mounted only while open, so every open starts blank
// ---------------------------------------------------------------------------

interface BlockUserDialogProps {
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (payload: CreateBlockedUserPayload) => void;
}

function BlockUserDialog({ submitting, error, onClose, onSubmit }: Readonly<BlockUserDialogProps>) {
  const [blockType, setBlockType] = useState<BlockType>('IP');
  const [ipAddress, setIpAddress] = useState('');
  const [countryCode, setCountryCode] = useState(DEFAULT_COUNTRY_CODE);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [duration, setDuration] = useState<BlockDuration>('TEMPORARY');
  const [endDate, setEndDate] = useState('');

  const hasTarget =
    blockType === 'IP' ? ipAddress.trim() !== '' : countryCode !== '' && phoneNumber.length >= 4;
  const canSubmit = hasTarget && (duration === 'PERMANENT' || endDate !== '') && !submitting;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onSubmit({
      block_type: blockType,
      ...(blockType === 'IP'
        ? { ip_address: ipAddress.trim() }
        : { dial_code: countryCode, phone_number: phoneNumber }),
      duration_type: duration,
      ends_at: duration === 'TEMPORARY' ? endOfDayEpoch(endDate) : null,
    });
  };

  return (
    <Dialog open onOpenChange={(open: boolean) => !open && !submitting && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Block user</DialogTitle>
            <DialogDescription className="text-black">
              A blocked IP address or number cannot request an OTP.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-5">
            <RadioRow
              legend="Block by"
              name="block-type"
              value={blockType}
              options={TYPE_OPTIONS}
              onChange={setBlockType}
            />

            {blockType === 'IP' ? (
              <div className="space-y-2">
                <Label htmlFor="block-ip">IP address</Label>
                <Input
                  id="block-ip"
                  value={ipAddress}
                  onChange={(e) => setIpAddress(e.target.value)}
                  placeholder="e.g. 203.0.113.7"
                  autoComplete="off"
                />
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="block-phone">Phone number</Label>
                <div className="flex gap-2">
                  <CountryCodeSelect value={countryCode} onChange={setCountryCode} />
                  <input
                    id="block-phone"
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, ''))}
                    maxLength={15}
                    autoComplete="off"
                    className="min-w-0 flex-1 rounded-lg border border-gray-300 px-4 py-2.5 text-black focus:border-teal-500 focus:ring-1 focus:ring-teal-500 focus:outline-none"
                    placeholder="Phone number"
                  />
                </div>
              </div>
            )}

            <RadioRow
              legend="Block duration"
              name="block-duration"
              value={duration}
              options={DURATION_OPTIONS}
              onChange={setDuration}
            />

            {duration === 'TEMPORARY' && (
              <div className="space-y-2">
                <Label htmlFor="block-end-date">End date</Label>
                <Input
                  id="block-end-date"
                  type="date"
                  min={todayInputValue()}
                  max="2099-12-31"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
                <p className="text-xs text-black">Blocked until the end of this day.</p>
              </div>
            )}

            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {submitting ? 'Blocking…' : 'Block user'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// UnblockDialog
// ---------------------------------------------------------------------------

interface UnblockDialogProps {
  row: BlockedUser;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

function UnblockDialog({
  row,
  submitting,
  error,
  onClose,
  onConfirm,
}: Readonly<UnblockDialogProps>) {
  return (
    <Dialog open onOpenChange={(open: boolean) => !open && !submitting && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Unblock {blockedValue(row)}?</DialogTitle>
          <DialogDescription className="text-black">
            It will be able to request OTPs again immediately.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={onConfirm} disabled={submitting}>
            {submitting ? 'Unblocking…' : 'Unblock'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// BlockedUsersPage
// ---------------------------------------------------------------------------

export default function BlockedUsersPage() {
  const qc = useQueryClient();

  const [pageNumber, setPageNumber] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [filters, setFilters] = useState<BlockedUserFilters>({ search: '', type: '', status: '' });
  const [addOpen, setAddOpen] = useState(false);
  const [unblockRow, setUnblockRow] = useState<BlockedUser | null>(null);

  const { data, isLoading, isError, error, isFetching } = useQuery({
    queryKey: ['blocked-users', pageNumber, pageSize, filters],
    queryFn: () => fetchBlockedUsers(pageNumber, pageSize, filters),
    placeholderData: keepPreviousData,
  });

  const rows = data?.data ?? [];
  const totalItems = data?.totalItems ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const startItem = (pageNumber - 1) * pageSize + 1;
  const endItem = Math.min(pageNumber * pageSize, totalItems);

  const refresh = () => {
    setPageNumber(1);
    qc.invalidateQueries({ queryKey: ['blocked-users'] });
  };

  const blockMut = useMutation({
    mutationFn: blockUser,
    onSuccess: () => {
      setAddOpen(false);
      refresh();
    },
  });

  const unblockMut = useMutation({
    mutationFn: unblockUser,
    onSuccess: () => {
      setUnblockRow(null);
      refresh();
    },
  });

  const setFilter = (patch: Partial<BlockedUserFilters>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
    setPageNumber(1);
  };

  const openAdd = () => {
    blockMut.reset();
    setAddOpen(true);
  };

  const openUnblock = (row: BlockedUser) => {
    unblockMut.reset();
    setUnblockRow(row);
  };

  const hasFilters = !!(filters.search || filters.type || filters.status);
  const navBtn =
    'inline-flex h-8 w-8 items-center justify-center rounded-md border border-gray-200 bg-white text-black transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40';

  const renderMessageRow = (content: React.ReactNode) => (
    <tr>
      <td colSpan={TABLE_COLUMN_COUNT} className="py-16 text-center">
        <div className="flex flex-col items-center gap-2 text-sm text-black">{content}</div>
      </td>
    </tr>
  );

  const renderBody = () => {
    if (isLoading) {
      return renderMessageRow(
        <>
          <RefreshCw className="h-5 w-5 animate-spin text-teal-600" />
          Loading blocked users…
        </>,
      );
    }
    if (isError) {
      return renderMessageRow(
        <>
          <span className="font-semibold text-red-600">Could not load blocked users</span>
          <span className="text-red-600">{(error as Error)?.message}</span>
        </>,
      );
    }
    if (rows.length === 0) {
      return renderMessageRow(
        <>
          <Ban className="h-5 w-5 text-black/40" />
          {hasFilters ? 'No blocks match the current filters' : 'No one is blocked yet'}
        </>,
      );
    }
    return rows.map((row) => {
      const isIp = row.block_type === 'IP';
      const TypeIcon = isIp ? Globe : Phone;
      const status = STATUS_META[row.status];
      return (
        <tr key={row.id} className="transition-colors hover:bg-teal-50/40">
          <td className={`${TD} font-semibold tabular-nums`}>{blockedValue(row)}</td>
          <td className={TD}>
            <span className="inline-flex items-center gap-1.5">
              <TypeIcon className="h-3.5 w-3.5" />
              {isIp ? 'IP address' : 'Number'}
            </span>
          </td>
          <td className={TD}>{row.duration_type === 'PERMANENT' ? 'Permanent' : 'Temporary'}</td>
          <td className={`${TD} tabular-nums`}>{fmtDate(row.ends_at)}</td>
          <td className={`${TD} tabular-nums`}>{fmtDate(row.created_at)}</td>
          <td className={TD}>
            <span
              className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium ring-1 ${status.className}`}
            >
              {status.label}
            </span>
          </td>
          <td className={`${TD} text-right`}>
            {row.status === 'active' && (
              <Button variant="outline" size="sm" onClick={() => openUnblock(row)}>
                Unblock
              </Button>
            )}
          </td>
        </tr>
      );
    });
  };

  return (
    <div className="flex h-full min-w-0 flex-col p-5 md:p-6">
      {/* Header */}
      <div className="mb-4 flex shrink-0 items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-black">Block User</h1>
          <p className="text-sm text-black">Stop an IP address or number from requesting OTPs</p>
        </div>
        <Button onClick={openAdd}>
          <Plus className="mr-1.5 h-4 w-4" />
          Add
        </Button>
      </div>

      {/* Filters */}
      <div className="mb-3 flex shrink-0 flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-black/50" />
          <Input
            placeholder="Search IP or number…"
            aria-label="Search IP or number"
            value={filters.search}
            onChange={(e) => setFilter({ search: e.target.value })}
            className="h-9 w-64 bg-white pl-8"
          />
        </div>

        <Select
          value={filters.type || 'all'}
          onValueChange={(v) => setFilter({ type: v === 'all' ? '' : (v as BlockType) })}
        >
          <SelectTrigger className="h-9 w-36 bg-white" aria-label="Filter by type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            {TYPE_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={filters.status || 'all'}
          onValueChange={(v) => setFilter({ status: v === 'all' ? '' : (v as BlockStatus) })}
        >
          <SelectTrigger className="h-9 w-36 bg-white" aria-label="Filter by status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            {(Object.keys(STATUS_META) as BlockStatus[]).map((status) => (
              <SelectItem key={status} value={status}>
                {STATUS_META[status].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {isFetching && !isLoading && <span className="ml-1 text-xs text-black">Refreshing…</span>}
      </div>

      {/* Table */}
      <div className="min-h-0 flex-1 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="h-full overflow-auto">
          <table className="w-full min-w-190 border-separate border-spacing-0">
            <thead>
              <tr>
                <th className={`${TH} min-w-48`}>IP / Number</th>
                <th className={TH}>Type</th>
                <th className={TH}>Duration</th>
                <th className={TH}>End date</th>
                <th className={TH}>Blocked on</th>
                <th className={TH}>Status</th>
                <th className={`${TH} w-24`}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>{renderBody()}</tbody>
          </table>
        </div>
      </div>

      {/* Pagination */}
      {totalItems > 0 && (
        <div className="mt-3 flex shrink-0 flex-wrap items-center justify-between gap-y-2 text-xs text-black">
          <span>
            Showing{' '}
            <span className="font-semibold">
              {startItem}–{endItem}
            </span>{' '}
            of <span className="font-semibold">{totalItems}</span>
          </span>
          <div className="flex items-center gap-3">
            <span>Rows:</span>
            <Select
              value={String(pageSize)}
              onValueChange={(v) => {
                setPageSize(Number(v));
                setPageNumber(1);
              }}
            >
              <SelectTrigger className="h-8 w-20 text-xs" aria-label="Rows per page">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[25, 50, 100].map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <button
              type="button"
              className={navBtn}
              onClick={() => setPageNumber((p) => p - 1)}
              disabled={pageNumber <= 1}
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="tabular-nums">
              Page {pageNumber} of {totalPages}
            </span>
            <button
              type="button"
              className={navBtn}
              onClick={() => setPageNumber((p) => p + 1)}
              disabled={pageNumber >= totalPages}
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Dialogs */}
      {addOpen && (
        <BlockUserDialog
          submitting={blockMut.isPending}
          error={blockMut.error ? (blockMut.error as Error).message : null}
          onClose={() => setAddOpen(false)}
          onSubmit={(payload) => blockMut.mutate(payload)}
        />
      )}
      {unblockRow && (
        <UnblockDialog
          row={unblockRow}
          submitting={unblockMut.isPending}
          error={unblockMut.error ? (unblockMut.error as Error).message : null}
          onClose={() => setUnblockRow(null)}
          onConfirm={() => unblockMut.mutate(unblockRow.id)}
        />
      )}
    </div>
  );
}
