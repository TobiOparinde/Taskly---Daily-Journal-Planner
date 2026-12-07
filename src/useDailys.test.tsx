import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDailys } from './useDailys';
import { CalendarPage } from './CalendarPage';
vi.mock('./useAuth', () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock('./firebase', () => ({ db: {} }));

describe('recurring dailys', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 15, 23, 59, 59));
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('shows a green dot under fully completed dates and updates it when toggled', () => {
    localStorage.setItem('taskly_dailys', JSON.stringify([
      { id: 'a', title: 'Stretch', createdOn: '2026-10-14', removedOn: null, completedDates: ['2026-10-14', '2026-10-15'] },
      { id: 'b', title: 'Walk', createdOn: '2026-10-15', removedOn: null, completedDates: [] },
      { id: 'c', title: 'Read', createdOn: '2026-10-14', removedOn: '2026-10-15', completedDates: ['2026-10-14'] },
    ]));
    render(<CalendarPage tasks={[]} onAdd={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} onToggle={vi.fn()} />);
    const completedDays = () => screen.getAllByRole('button', { name: /all daily tasks complete/i });
    expect(completedDays()).toHaveLength(1);
    expect(completedDays()[0]).toHaveTextContent('14');
    const walk = screen.getByRole('checkbox', { name: 'Walk' });
    fireEvent.click(walk);
    expect(completedDays()).toHaveLength(2);
    const today = screen.getByRole('button', { name: /October 15, 2026, all daily tasks complete/i });
    expect(today).toHaveClass('bg-stone-700');
    expect(today.querySelector('[aria-hidden="true"] span')).toHaveClass('h-1', 'w-1', 'bg-[#303a34]');
    fireEvent.click(walk);
    expect(completedDays()).toHaveLength(1);
    expect(today.querySelector('[aria-hidden="true"] span')).toBeNull();
  });

  it('keeps the checklist but clears checks at midnight, including after reload', () => {
    const { result, unmount } = renderHook(() => useDailys());
    act(() => result.current.addDaily('Take vitamin'));
    const id = result.current.dailys[0].id;
    act(() => result.current.toggleDaily(id));
    expect(result.current.dailys[0].completedOn).toBe(result.current.today);
    act(() => vi.advanceTimersByTime(1100));
    expect(result.current.today).toBe('2026-10-16');
    expect(result.current.dailys[0].title).toBe('Take vitamin');
    expect(result.current.dailys[0].completedOn).toBeNull();
    expect(result.current.dailys[0].completedOn).not.toBe(result.current.today);
    unmount();
    const reloaded = renderHook(() => useDailys());
    expect(reloaded.result.current.dailys).toHaveLength(1);
    expect(reloaded.result.current.dailys[0].completedOn).not.toBe(reloaded.result.current.today);
  });

  it('clears stored checkmarks when reopened several days later', () => {
    const first = renderHook(() => useDailys());
    act(() => first.result.current.addDaily('Take vitamin'));
    act(() => first.result.current.toggleDaily(first.result.current.dailys[0].id));
    first.unmount();
    vi.setSystemTime(new Date(2026, 9, 20, 9));
    const later = renderHook(() => useDailys());
    expect(later.result.current.dailys[0].completedOn).toBeNull();
    expect(later.result.current.dailys[0].title).toBe('Take vitamin');
    expect(JSON.parse(localStorage.getItem('taskly_dailys')!)[0].completedDates).toEqual(['2026-10-15']);
  });

  it('resets when returning to a sleeping tab on a later day', () => {
    const { result } = renderHook(() => useDailys());
    act(() => result.current.addDaily('Take vitamin'));
    act(() => result.current.toggleDaily(result.current.dailys[0].id));
    vi.setSystemTime(new Date(2026, 9, 18, 10));
    act(() => window.dispatchEvent(new Event('focus')));
    expect(result.current.today).toBe('2026-10-18');
    expect(result.current.dailys[0].completedOn).toBeNull();
  });

  it('persists checks, allows unchecking, and permanently removes a daily', () => {
    const first = renderHook(() => useDailys());
    act(() => first.result.current.addDaily('Take vitamin'));
    const id = first.result.current.dailys[0].id;
    act(() => first.result.current.toggleDaily(id));
    first.unmount();
    const next = renderHook(() => useDailys());
    expect(next.result.current.dailys[0].completedOn).toBe(next.result.current.today);
    act(() => next.result.current.toggleDaily(id));
    expect(next.result.current.dailys[0].completedOn).toBeNull();
    act(() => next.result.current.removeDaily(id));
    next.unmount();
    expect(renderHook(() => useDailys()).result.current.dailys).toEqual([]);
  });

  it('preserves separate daily history and never backdates new items', () => {
    const { result, rerender } = renderHook(({ date }) => useDailys(date), { initialProps: { date: '2026-10-15' } });
    act(() => result.current.addDaily('Take vitamin'));
    const id = result.current.dailys[0].id;
    act(() => result.current.toggleDaily(id));
    vi.setSystemTime(new Date(2026, 9, 16, 10));
    rerender({ date: '2026-10-16' });
    expect(result.current.dailys[0].completedOn).toBeNull();
    act(() => result.current.addDaily('Stretch'));
    expect(result.current.dailys).toHaveLength(2);
    rerender({ date: '2026-10-15' });
    expect(result.current.dailys).toHaveLength(1);
    expect(result.current.dailys[0].completedOn).toBe('2026-10-15');
    act(() => result.current.toggleDaily(id));
    expect(result.current.dailys[0].completedOn).toBe('2026-10-15');
    rerender({ date: '2026-10-14' });
    expect(result.current.dailys).toEqual([]);
    rerender({ date: '2026-10-20' });
    expect(result.current.dailys).toHaveLength(2);
    expect(result.current.dailys.every(item => item.completedOn === null)).toBe(true);
  });

  it('removing a daily preserves earlier days across reloads', () => {
    const first = renderHook(() => useDailys());
    act(() => first.result.current.addDaily('Take vitamin'));
    const id = first.result.current.dailys[0].id;
    act(() => first.result.current.toggleDaily(id));
    vi.setSystemTime(new Date(2026, 9, 16, 10));
    act(() => first.result.current.removeDaily(id));
    first.unmount();
    const { result, rerender } = renderHook(({ date }) => useDailys(date), { initialProps: { date: '2026-10-15' } });
    expect(result.current.dailys[0].completedOn).toBe('2026-10-15');
    rerender({ date: '2026-10-16' });
    expect(result.current.dailys).toEqual([]);
    rerender({ date: '2026-10-20' });
    expect(result.current.dailys).toEqual([]);
  });

  it('migrates existing dailys without discarding their known completion', () => {
    localStorage.setItem('taskly_dailys', JSON.stringify([{ id: 'old', title: 'Take vitamin', completedOn: '2026-10-14' }]));
    const { result, rerender } = renderHook(({ date }) => useDailys(date), { initialProps: { date: '2026-10-15' } });
    expect(result.current.dailys[0].completedOn).toBeNull();
    rerender({ date: '2026-10-14' });
    expect(result.current.dailys[0].completedOn).toBe('2026-10-14');
  });
});
