// 023 T027 (FR-044; contracts/coach-ui.md A4): `Download coach record` saves the record as one text file of its own,
// built on press, and nothing when there is nothing to save.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CoachRecord } from '@/core/coach/record';
import { coachRecordFile } from '@/core/export/coach-record-file';
import { coachRecordFileName } from '@/core/export/download-names';
import { DownloadCoachRecord } from '@/entrypoints/sidepanel/components/DownloadCoachRecord';
import { STORED_START, storedCoachRecord } from '../../support/stored-meetings';

afterEach(cleanup);

const meeting = { startedAt: STORED_START };
const record = (): CoachRecord => storedCoachRecord('m1', { phase: 'ended' });

function setup(over: Partial<Parameters<typeof DownloadCoachRecord>[0]> = {}) {
  const save = vi.fn((_name: string, _data: BlobPart, _type: string) => undefined);
  const load = vi.fn(() => Promise.resolve<CoachRecord | null>(record()));
  render(<DownloadCoachRecord meeting={meeting} available load={load} save={save} {...over} />);
  return { save, load };
}

describe('DownloadCoachRecord', () => {
  it('is a secondary button that reads nothing until it is pressed', () => {
    const { load } = setup();
    const button = screen.getByRole('button', { name: 'Download coach record' });
    expect(button.className).toContain('secondary');
    expect(load).not.toHaveBeenCalled();
  });

  it('saves one text file named after the meeting with Coach, holding the record file', async () => {
    const { save, load } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Download coach record' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(load).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(
      coachRecordFileName(STORED_START),
      coachRecordFile(meeting, record()),
      'text/plain;charset=utf-8',
    );
    expect(save.mock.calls[0]![0]).toBe('Meeting — 07-10-2026 at 14h30 — Coach.txt');
  });

  it('is absent when there is no closed record', () => {
    setup({ available: false });
    expect(screen.queryByRole('button', { name: 'Download coach record' })).toBeNull();
  });

  it('saves nothing when the record is gone or cannot be read', async () => {
    const gone = setup({ load: () => Promise.resolve(null) });
    fireEvent.click(screen.getByRole('button', { name: 'Download coach record' }));
    await new Promise((r) => setTimeout(r, 10));
    expect(gone.save).not.toHaveBeenCalled();
    cleanup();
    const broken = setup({ load: () => Promise.reject(new Error('unreadable')) });
    fireEvent.click(screen.getByRole('button', { name: 'Download coach record' }));
    await new Promise((r) => setTimeout(r, 10));
    expect(broken.save).not.toHaveBeenCalled();
  });
});
