'use client';

import React, { useState, useRef, useMemo, useEffect } from 'react';
import { Plus, Trash2, Check, Pencil, X, Sparkles, Flame, Search, StickyNote, Activity } from 'lucide-react';
import { toast } from 'sonner';
import { Habit, HabitLog, HABIT_CATEGORIES } from '../../../lib/habitTypes';
import { makeLogKey, getCurrentStreak, getHabitStats } from '../../../lib/habitUtils';
import { calculateHabitHealth } from '../../../lib/analyticsUtils';
import { IntelligenceEngine } from '../../../lib/intelligence/intelligenceEngine';

const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export interface HabitGridProps {
  habits: Habit[];
  logs: HabitLog;
  year: number;
  month: number;
  daysInMonth: number;
  onToggleCell: (habitId: string, day: number) => void;
  onAddHabit: () => void;
  onDeleteHabit: (habitId: string) => void;
  onUpdateHabit: (habitId: string, updates: Partial<Habit>) => void;
}

const PLACEHOLDER_NAMES = new Set(['new habit']);
const isPlaceholderName = (name: string) => PLACEHOLDER_NAMES.has(name.trim().toLowerCase());

const getDayOfWeek = (year: number, month: number, day: number) => {
  const d = new Date(year, month - 1, day);
  return d.getDay();
};

export default function HabitGrid({
  habits,
  logs,
  year,
  month,
  daysInMonth,
  onToggleCell,
  onAddHabit,
  onDeleteHabit,
  onUpdateHabit,
}: HabitGridProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmoji, setEditEmoji] = useState('');
  const [editGoal, setEditGoal] = useState(5);
  const [editCategory, setEditCategory] = useState<string>('🏃 Fitness');
  const [editNotes, setEditNotes] = useState<string>('');
  const [pulseCells, setPulseCells] = useState<Set<string>>(new Set());

  const [isToggling, setIsToggling] = useState<Record<string, boolean>>({});

  // Filter & Search states
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeNotesHabitId, setActiveNotesHabitId] = useState<string | null>(null);

  const editNameRef = useRef<HTMLInputElement>(null);
  // A habit just added with "Add Habit" opens straight in edit mode. If the user
  // cancels without naming it, it's removed, so unnamed "New Habit" rows don't pile up.
  const prevHabitIdsRef = useRef<Set<string> | null>(null);
  const freshHabitIdRef = useRef<string | null>(null);

  const today = useMemo(() => new Date(), []);
  const todayDay =
    today.getFullYear() === year && today.getMonth() + 1 === month
      ? today.getDate()
      : -1;

  const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  // Deterministic Trends
  const trends = useMemo(() => IntelligenceEngine.generateTrends(habits, logs, today), [habits, logs, today]);

  // Filter habits by search query and category
  const filteredHabits = useMemo(() => {
    return habits.filter(h => {
      const matchesSearch = h.name.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesCategory =
        selectedCategory === 'All' ||
        h.category === selectedCategory ||
        h.category?.includes(selectedCategory.split(' ')[1] || '');
      return matchesSearch && matchesCategory;
    });
  }, [habits, searchQuery, selectedCategory]);

  const startEdit = (habit: Habit) => {
    setEditingId(habit.id);
    setEditName(habit.name);
    setEditEmoji(habit.emoji);
    setEditGoal(habit.goal);
    setEditCategory(habit.category || '🏃 Fitness');
    setEditNotes(habit.notes || '');
    setTimeout(() => {
      editNameRef.current?.focus();
      editNameRef.current?.select();
    }, 50);
  };

  useEffect(() => {
    const ids = new Set(habits.map(h => h.id));
    const prev = prevHabitIdsRef.current;
    prevHabitIdsRef.current = ids;
    if (!prev) return; // first render: existing habits, nothing was just added
    const added = habits.filter(h => !prev.has(h.id));
    if (added.length !== 1 || !isPlaceholderName(added[0].name)) return;
    freshHabitIdRef.current = added[0].id;
    setSearchQuery('');
    setSelectedCategory('All');
    startEdit(added[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [habits]);

  const saveEdit = (habitId: string) => {
    if (!editName.trim()) {
      toast.error('Habit name cannot be empty');
      return;
    }

    onUpdateHabit(habitId, {
      name: editName.trim(),
      emoji: editEmoji.trim() || '⭐',
      goal: Math.max(1, Math.min(daysInMonth, editGoal)),
      category: editCategory,
      notes: editNotes.trim(),
    });
    if (freshHabitIdRef.current === habitId) freshHabitIdRef.current = null;
    setEditingId(null);
    toast.success('Habit updated');
  };

  const cancelEdit = () => {
    const freshId = freshHabitIdRef.current;
    if (freshId && freshId === editingId) {
      freshHabitIdRef.current = null;
      const habit = habits.find(h => h.id === freshId);
      const hasCheckIns = Object.keys(logs).some(k => k.startsWith(`${freshId}_`) && logs[k]);
      if (habit && isPlaceholderName(habit.name) && !hasCheckIns) {
        onDeleteHabit(freshId);
        toast('New habit discarded');
      }
    }
    setEditingId(null);
  };

  const handleToggle = (habitId: string, day: number) => {
    const cellKey = makeLogKey(habitId, year, month, day);
    if (isToggling[cellKey]) return;
    setIsToggling(prev => ({ ...prev, [cellKey]: true }));
    
    const wasChecked = !!logs[cellKey];

    // Micro-interaction: Haptic Feedback
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(wasChecked ? 20 : [30, 50, 30]);
    }

    onToggleCell(habitId, day);

    setPulseCells(prev => {
      const next = new Set(prev);
      next.add(cellKey);
      return next;
    });

    setTimeout(() => {
      setPulseCells(prev => {
        const next = new Set(prev);
        next.delete(cellKey);
        return next;
      });
    }, 250);

    setTimeout(() => {
      setIsToggling(prev => ({ ...prev, [cellKey]: false }));
    }, 500);
  };

  const handleDelete = (habitId: string, habitName: string) => {
    onDeleteHabit(habitId);
    toast.success(`"${habitName}" removed`);
  };

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white shadow-sm overflow-hidden transition-all">
      {/* Header & Controls */}
      <div className="p-5 border-b border-slate-100 bg-slate-50/60 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 tracking-tight">Daily Habit Grid</h2>
              <p className="text-xs text-slate-500">Track daily consistency and hit monthly target goals</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onAddHabit}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 active:scale-[0.98] transition-all"
            >
              <Plus className="h-4 w-4" /> Add Habit
            </button>
          </div>
        </div>

        {/* Category Filter Tabs & Quick Search */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 pt-1">
          {/* Category Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            <button
              onClick={() => setSelectedCategory('All')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                selectedCategory === 'All'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              All Categories ({habits.length})
            </button>
            {HABIT_CATEGORIES.map(cat => {
              const catCount = habits.filter(h => h.category === cat.id || h.category === cat.label).length;
              return (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap border transition-all ${
                    selectedCategory === cat.id
                      ? `${cat.bgColor} ${cat.color} ${cat.borderColor} ring-1 ring-emerald-400`
                      : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <span>{cat.emoji}</span>
                  <span>{cat.label}</span>
                  {catCount > 0 && <span className="opacity-70 text-[10px]">({catCount})</span>}
                </button>
              );
            })}
          </div>

          {/* Search Input */}
          <div className="relative min-w-[200px]">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search habits..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-1.5 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none placeholder:text-slate-400 shadow-sm"
            />
          </div>
        </div>
      </div>

      {/* Grid Table Container */}
      <div className="overflow-x-auto relative">
        {/* Mobile scroll banner */}
        <div className="sm:hidden text-[11px] font-semibold text-emerald-700 bg-emerald-50/90 px-4 py-1.5 border-b border-emerald-100 flex items-center justify-between">
          <span>👈 Swipe horizontally to view all days 👉</span>
          <span className="font-bold text-[10px] uppercase bg-white px-2 py-0.5 rounded-full border border-emerald-200">{daysInMonth} Days</span>
        </div>

        <table className="w-full border-collapse" style={{ minWidth: `${260 + daysInMonth * 44}px` }}>
          <thead>
            <tr className="bg-slate-50/90 text-xs font-semibold text-slate-500 border-b border-slate-200/80">
              <th className="sticky left-0 z-20 bg-slate-50 px-4 py-2.5 text-left border-r border-slate-200/80 shadow-[4px_0_10px_-2px_rgba(0,0,0,0.06)] min-w-[200px] uppercase tracking-wider text-[11px]">
                Habit Detail
              </th>
              {days.map(d => {
                const dow = getDayOfWeek(year, month, d);
                const isToday = d === todayDay;
                return (
                  <th
                    key={`day-header-${d}`}
                    className={`px-0 py-2 text-center min-w-[44px] w-[44px] border-r border-slate-200/50 ${
                      isToday ? 'bg-emerald-50/80 border-emerald-300' : ''
                    }`}
                  >
                    <div className="flex flex-col items-center gap-0.5">
                      <span className={`text-[10px] font-bold ${isToday ? 'text-emerald-700' : 'text-slate-400'}`}>
                        {DAY_LETTERS[dow]}
                      </span>
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-lg text-xs font-black ${
                          isToday ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-700'
                        }`}
                      >
                        {d}
                      </span>
                    </div>
                  </th>
                );
              })}
              <th className="sticky right-0 z-20 bg-slate-50 px-3 py-2.5 text-center border-l border-slate-200/80 text-[11px] uppercase tracking-wider">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredHabits.length === 0 && (
              <tr>
                <td colSpan={daysInMonth + 2} className="py-16 text-center">
                  <div className="flex flex-col items-center justify-center space-y-3">
                    <div className="w-12 h-12 bg-slate-100 rounded-full flex items-center justify-center">
                      <span className="text-2xl opacity-50">🍃</span>
                    </div>
                    <p className="text-slate-500 font-medium text-sm">No habits found.</p>
                    <button
                      onClick={onAddHabit}
                      className="mt-2 text-xs font-bold text-emerald-600 hover:text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-lg transition-colors"
                    >
                      Plant a new habit
                    </button>
                  </div>
                </td>
              </tr>
            )}
            {filteredHabits.map((habit, rowIdx) => {
              const isEditing = editingId === habit.id;
              const rowBg = rowIdx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40';
              const currentStreak = getCurrentStreak(habit, logs, year, month, daysInMonth);
              const stats = getHabitStats(habit, logs, daysInMonth, year, month);
              const health = calculateHabitHealth(habit, logs);
              const habitTrend = trends.find(t => t.habitId === habit.id);

              return (
                <tr 
                  key={`${habit.id}-${rowIdx}`} 
                  className={`${rowBg} hover:bg-slate-50 transition-colors group`}
                >
                  {/* Habit Name / Edit Cell */}
                  <td className={`sticky left-0 z-10 border-r border-slate-200 shadow-[4px_0_12px_rgba(0,0,0,0.06)] px-4 py-3 min-w-[210px] max-w-[210px] w-[210px] ${rowIdx % 2 === 0 ? 'bg-white' : 'bg-[#fcfdfd]'} group-hover:bg-slate-100/90 transition-colors`}>
                    {isEditing ? (
                      <div className="space-y-2 py-1 min-w-[190px]">
                        <div className="flex gap-1.5">
                          <input
                            value={editEmoji}
                            onChange={e => setEditEmoji(e.target.value)}
                            className="w-9 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center text-xs"
                            maxLength={2}
                          />
                          <input
                            ref={editNameRef}
                            value={editName}
                            placeholder="Name your habit"
                            onChange={e => setEditName(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') saveEdit(habit.id);
                              if (e.key === 'Escape') cancelEdit();
                            }}
                            className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-900 focus:border-emerald-500 focus:outline-none"
                          />
                        </div>

                        {/* Category Selector */}
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-slate-400 uppercase">Category</label>
                          <select
                            value={editCategory}
                            onChange={e => setEditCategory(e.target.value)}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800"
                          >
                            {HABIT_CATEGORIES.map(c => (
                              <option key={c.id} value={c.id}>
                                {c.emoji} {c.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Notes input */}
                        <div className="space-y-1">
                          <label className="text-[10px] font-bold text-slate-400 uppercase">Notes / Description</label>
                          <input
                            type="text"
                            placeholder="Optional habit notes..."
                            value={editNotes}
                            onChange={e => setEditNotes(e.target.value)}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800"
                          />
                        </div>

                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                          <span>Target:</span>
                          <input
                            type="number"
                            value={editGoal}
                            min={1}
                            max={daysInMonth}
                            onChange={e => setEditGoal(parseInt(e.target.value, 10) || 1)}
                            className="w-14 rounded-lg border border-slate-200 bg-white px-1.5 py-0.5 text-xs font-semibold text-slate-900"
                          />
                          <span>days/mo</span>
                        </div>

                        <div className="flex gap-1 pt-1">
                          <button
                            onClick={() => saveEdit(habit.id)}
                            className="flex-1 flex items-center justify-center gap-1 rounded-md bg-emerald-600 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                          >
                            <Check className="h-3 w-3" /> Save
                          </button>
                          <button
                            onClick={cancelEdit}
                            className="flex-1 flex items-center justify-center gap-1 rounded-md border border-slate-200 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                          >
                            <X className="h-3 w-3" /> Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-2.5 min-w-[190px]">
                        <span className="text-xl shrink-0 mt-0.5">{habit.emoji}</span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-xs font-bold text-slate-900">{habit.name}</p>
                            {habit.notes && (
                              <button
                                onClick={() => setActiveNotesHabitId(activeNotesHabitId === habit.id ? null : habit.id)}
                                title={habit.notes}
                                className="text-amber-500 hover:text-amber-600"
                              >
                                <StickyNote size={12} />
                              </button>
                            )}
                          </div>

                          {/* Category badge & stats line */}
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="inline-block px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold">
                              {habit.category || '🏃 Fitness'}
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-orange-600 bg-orange-50 px-1.5 py-0.5 rounded-md">
                              <Flame size={10} />
                              {currentStreak}d
                            </span>
                            <span className="text-[10px] font-semibold text-slate-400">
                              {stats.pct}% rate
                            </span>
                          </div>
                          
                          {/* Habit Health & Trend Badges */}
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            <div 
                              title={health.description}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold cursor-help
                                ${health.status === '🌱 THRIVING' ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' :
                                  health.status === '🌿 STABLE' ? 'bg-blue-50 text-blue-700 border border-blue-100' :
                                  health.status === '🍂 NEEDS ATTENTION' ? 'bg-rose-50 text-rose-700 border border-rose-100' :
                                  'bg-slate-50 text-slate-600 border border-slate-200'
                                }
                              `}
                            >
                              <Activity size={10} />
                              {health.status}
                            </div>
                            
                            {habitTrend && habitTrend.status !== 'INSUFFICIENT_DATA' && habitTrend.status !== 'STABLE' && (
                              <div
                                title={habitTrend.evidence}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold cursor-help
                                  ${habitTrend.status === 'IMPROVING' ? 'bg-indigo-50 text-indigo-700 border border-indigo-100' : 'bg-orange-50 text-orange-700 border border-orange-100'}`}
                              >
                                <span>{habitTrend.icon}</span>
                                <span>{habitTrend.status}</span>
                              </div>
                            )}
                          </div>

                          {/* Notes preview drawer */}
                          {activeNotesHabitId === habit.id && habit.notes && (
                            <div className="text-[11px] text-amber-800 bg-amber-50 p-2 rounded-lg border border-amber-200/60 mt-1 italic">
                              &quot;{habit.notes}&quot;
                            </div>
                          )}

                          {habit.lastCompletedTime && (
                            <div className="text-[9px] text-slate-400 italic">
                              Done at {habit.lastCompletedTime} today
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </td>

                  {/* Days Matrix Cells */}
                  {days.map(d => {
                    const cellKey = makeLogKey(habit.id, year, month, d);
                    const checked = !!logs[cellKey];
                    const isToday = d === todayDay;
                    const isPulsing = pulseCells.has(cellKey);
                    return (
                      <td
                        key={`cell-${habit.id}-${d}`}
                        className={`p-0.5 text-center border-r border-slate-200/40 ${
                          isToday ? 'bg-emerald-50/40' : ''
                        }`}
                      >
                        <button
                          onClick={() => handleToggle(habit.id, d)}
                          aria-label={`${checked ? 'Uncheck' : 'Check'} ${habit.name} on day ${d}`}
                          className={`inline-flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-xl text-xs transition-all duration-150 ${
                            isPulsing ? 'scale-125 shadow-md ring-2 ring-emerald-400' : ''
                          } ${
                            checked
                              ? 'bg-emerald-600 text-white font-bold shadow-sm hover:bg-emerald-700'
                              : 'bg-slate-100/80 text-transparent hover:bg-slate-200/80 hover:text-slate-300'
                          } ${isToggling[cellKey] ? 'opacity-50 pointer-events-none cursor-wait' : ''}`}
                          disabled={isToggling[cellKey]}
                        >
                          <Check className="h-5 w-5 stroke-[3]" />
                        </button>
                      </td>
                    );
                  })}

                  {/* Actions Cell */}
                  <td className={`sticky right-0 z-10 border-l border-slate-200 px-2 py-2 text-center min-w-[60px] max-w-[60px] w-[60px] ${rowIdx % 2 === 0 ? 'bg-white' : 'bg-[#fcfdfd]'} group-hover:bg-slate-100/90 transition-colors`}>
                    <div className="flex items-center justify-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={() => startEdit(habit)}
                        title="Edit habit"
                        className="rounded-lg p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition-colors"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => handleDelete(habit.id, habit.name)}
                        title="Delete habit"
                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}

            {/* Empty State */}
            {filteredHabits.length === 0 && (
              <tr>
                <td colSpan={daysInMonth + 2} className="py-12 px-4 text-center">
                  <div className="flex flex-col items-center justify-center max-w-sm mx-auto">
                    <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center text-2xl mb-3 shadow-sm">
                      🌱
                    </div>
                    <h3 className="text-base font-bold text-slate-900">No matching habits</h3>
                    <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                      {searchQuery || selectedCategory !== 'All'
                        ? 'No habits match your active search or category filter. Try clearing filters.'
                        : 'Start building your daily streak! Add your first habit target to begin.'}
                    </p>
                    {searchQuery || selectedCategory !== 'All' ? (
                      <button
                        onClick={() => {
                          setSearchQuery('');
                          setSelectedCategory('All');
                        }}
                        className="mt-4 inline-flex items-center gap-2 rounded-xl bg-slate-100 border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200 transition-all"
                      >
                        Clear Filters
                      </button>
                    ) : (
                      <button
                        onClick={onAddHabit}
                        className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 active:scale-[0.98] transition-all"
                      >
                        <Plus className="h-4 w-4" /> Create First Habit
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
