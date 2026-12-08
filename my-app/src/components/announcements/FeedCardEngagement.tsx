'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SmilePlus, Trash2, Clock } from 'lucide-react';
import { FeedPost } from '../../types/index';
import {
  formatCommentTime,
  formatPersonName,
  formatRelativeTime,
} from '../../lib/hallwayDisplay';
import { formatJobRole, isGenericAuthorRole } from '../../lib/hallwayAuthorRole';
import { canDeleteComment } from '../../lib/permissions';
import UserAvatar from '../common/UserAvatar';
import { useApp } from '../../context/AppContext';
import type { User } from '../../types/index';

const AVAILABLE_REACTIONS = [
  { id: 'thumbsUp', emoji: '👍', label: 'Like' },
  { id: 'heart', emoji: '❤️', label: 'Love' },
  { id: 'clap', emoji: '👏', label: 'Applause' },
  { id: 'fire', emoji: '🔥', label: 'Fire' },
  { id: 'party', emoji: '🎉', label: 'Celebrate' },
  { id: 'hundred', emoji: '💯', label: '100' },
  { id: 'rocket', emoji: '🚀', label: 'Rocket' },
  { id: 'joy', emoji: '😂', label: 'Joy' },
] as const;

const COMMENT_QUICK_EMOJIS = ['🔥', '👏', '🙌', '❤️', '🎉', '😍'] as const;

const DEFAULT_REACTION_ID = 'party' as const;
const LONG_PRESS_MS = 400;
const HOVER_OPEN_MS = 280;

type ReactionId = (typeof AVAILABLE_REACTIONS)[number]['id'];
type EngagementPanel = 'reactions' | 'comments' | null;

function userKeyFor(id: string) {
  return `user${id.charAt(0).toUpperCase()}${id.slice(1)}`;
}

function displayStoredRole(role?: string | null): string {
  if (!role || isGenericAuthorRole(role)) return 'Team member';
  return formatJobRole(role) || role;
}

function reactorProfile(
  userKey: string,
  comments: FeedPost['comments'],
  currentUser: User,
  byUserRole?: Record<string, string>,
  byUserName?: Record<string, string>,
  byUserAvatar?: Record<string, string>
): { name: string; role: string; avatar: string } {
  const key = userKey.toLowerCase().trim();
  const viewerKey = String(currentUser?.email || currentUser?.id || currentUser?.name || '')
    .toLowerCase()
    .trim();

  const dbRole = byUserRole?.[key];
  const dbAvatar = byUserAvatar?.[key] || '';
  const dbName = byUserName?.[key] ? formatPersonName(byUserName[key]) : '';

  let commentName = '';
  let commentAvatar = '';
  let commentRole = '';
  const local = key.split('@')[0];
  for (const c of comments || []) {
    const handle = String(c.authorHandle || '').toLowerCase();
    const nameKey = String(c.authorName || '').toLowerCase().replace(/\s+/g, '');
    if (
      (handle && (handle === key || handle.split('@')[0] === local)) ||
      (local && nameKey.includes(local.replace(/[._-]/g, '')))
    ) {
      commentName = c.authorName;
      commentAvatar = c.authorAvatar || '';
      commentRole = c.authorRole || '';
      break;
    }
  }

  // Same identity everywhere: DesignMod/DB name+photo first, then comment row, then session.
  const isSelf = Boolean(key && key === viewerKey);
  return {
    name: dbName || commentName || (isSelf ? currentUser.name : formatPersonName(userKey)),
    role: displayStoredRole(dbRole || commentRole || (isSelf ? currentUser.role : '')),
    avatar: dbAvatar || commentAvatar || (isSelf ? currentUser.avatar : ''),
  };
}

function CollapsePanel({
  open,
  children,
}: {
  open: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`grid transition-[grid-template-rows] duration-300 ease-out ${
        open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
      }`}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="pt-3">{children}</div>
      </div>
    </div>
  );
}

type Props = {
  post: FeedPost;
  currentUser: User;
  footerClock?: string | null;
  footerClockAria?: string;
  canDeletePost: boolean;
  onDeletePost: () => void;
  addReaction: (postId: string, reactionType: string) => void | Promise<void>;
  addComment: (postId: string, content: string) => void | Promise<void>;
  likeComment: (postId: string, commentId: string) => void | Promise<void>;
  deleteComment: (postId: string, commentId: string) => Promise<boolean>;
  /** Home feed density — tighter footer chrome */
  compact?: boolean;
};

export default function FeedCardEngagement({
  post,
  currentUser,
  footerClock,
  footerClockAria,
  canDeletePost,
  onDeletePost,
  addReaction,
  addComment,
  likeComment,
  deleteComment,
  compact = false,
}: Props) {
  const { refreshFeed } = useApp();
  const [engagementPanel, setEngagementPanel] = useState<EngagementPanel>(null);
  const [reactionTab, setReactionTab] = useState<'all' | ReactionId>('all');
  const [newCommentText, setNewCommentText] = useState('');
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [showReactionPicker, setShowReactionPicker] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const [likingCommentId, setLikingCommentId] = useState<string | null>(null);

  const pickerRef = useRef<HTMLDivElement>(null);
  const commentInputRef = useRef<HTMLInputElement>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const hoverOpenTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);

  const reactions = post.reactions || {};
  const commentsList = post.comments || [];
  const commentsCount = Math.max(commentsList.length, post.commentsCount || 0);

  const activeReactionChips = useMemo(
    () =>
      AVAILABLE_REACTIONS.map((r) => ({
        ...r,
        count: Number(reactions[r.id]) || 0,
        mine: Boolean(reactions[userKeyFor(r.id)]),
      })).filter((r) => r.count > 0 || r.mine),
    [reactions]
  );

  const myReaction = useMemo(
    () => AVAILABLE_REACTIONS.find((r) => reactions[userKeyFor(r.id)]) || null,
    [reactions]
  );

  const byUser = useMemo(() => {
    return reactions.byUser && typeof reactions.byUser === 'object'
      ? (reactions.byUser as Record<string, string>)
      : {};
  }, [reactions]);

  const byUserAt = useMemo(() => {
    return reactions.byUserAt && typeof reactions.byUserAt === 'object'
      ? (reactions.byUserAt as Record<string, string>)
      : {};
  }, [reactions]);

  const byUserRole = useMemo(() => {
    return reactions.byUserRole && typeof reactions.byUserRole === 'object'
      ? (reactions.byUserRole as Record<string, string>)
      : {};
  }, [reactions]);

  const byUserName = useMemo(() => {
    return reactions.byUserName && typeof reactions.byUserName === 'object'
      ? (reactions.byUserName as Record<string, string>)
      : {};
  }, [reactions]);

  const byUserAvatar = useMemo(() => {
    return reactions.byUserAvatar && typeof reactions.byUserAvatar === 'object'
      ? (reactions.byUserAvatar as Record<string, string>)
      : {};
  }, [reactions]);

  const allReactors = useMemo(() => {
    const list = Object.entries(byUser).map(([key, type]) => {
      const profile = reactorProfile(
        key,
        commentsList,
        currentUser,
        byUserRole,
        byUserName,
        byUserAvatar
      );
      const meta = AVAILABLE_REACTIONS.find((r) => r.id === type);
      const reactedAt = byUserAt[key] || '';
      return {
        key,
        reactionId: type as ReactionId,
        emoji: meta?.emoji || '👍',
        reactedAt,
        ...profile,
      };
    });
    list.sort((a, b) => {
      const ta = a.reactedAt ? new Date(a.reactedAt).getTime() : 0;
      const tb = b.reactedAt ? new Date(b.reactedAt).getTime() : 0;
      return tb - ta;
    });
    return list;
  }, [byUser, byUserAt, byUserRole, byUserName, byUserAvatar, commentsList, currentUser]);

  const filteredReactors = useMemo(() => {
    if (reactionTab === 'all') return allReactors;
    return allReactors.filter((r) => r.reactionId === reactionTab);
  }, [allReactors, reactionTab]);

  const reactionTabCounts = useMemo(() => {
    const counts: Record<string, number> = { all: allReactors.length };
    for (const r of allReactors) {
      counts[r.reactionId] = (counts[r.reactionId] || 0) + 1;
    }
    return counts;
  }, [allReactors]);

  const reactionTabs = useMemo(() => {
    const tabs: { id: 'all' | ReactionId; label: string }[] = [
      { id: 'all', label: `All ${allReactors.length}` },
    ];
    for (const r of AVAILABLE_REACTIONS) {
      const n = reactionTabCounts[r.id] || 0;
      if (n > 0) tabs.push({ id: r.id, label: `${r.emoji} ${n}` });
    }
    return tabs;
  }, [allReactors.length, reactionTabCounts]);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current != null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const clearHoverOpenTimer = () => {
    if (hoverOpenTimerRef.current != null) {
      window.clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearLongPressTimer();
      clearHoverOpenTimer();
    };
  }, []);

  useEffect(() => {
    if (!showReactionPicker) return;
    const onDoc = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setShowReactionPicker(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [showReactionPicker]);

  useEffect(() => {
    if (engagementPanel === 'comments') {
      const t = window.setTimeout(() => commentInputRef.current?.focus(), 120);
      return () => window.clearTimeout(t);
    }
  }, [engagementPanel]);

  /** Pull latest reactions/comments when a panel opens (background feed poll is ~60s). */
  useEffect(() => {
    if (engagementPanel) void refreshFeed();
  }, [engagementPanel, refreshFeed]);

  const handleToggleReaction = async (reactionKey: string) => {
    try {
      await addReaction(post.id, reactionKey);
    } finally {
      setShowReactionPicker(false);
    }
  };

  const handleChipClick = (reactionId: ReactionId) => {
    if (engagementPanel === 'reactions' && reactionTab === reactionId) {
      setEngagementPanel(null);
      return;
    }
    setEngagementPanel('reactions');
    setReactionTab(reactionId);
    setShowReactionPicker(false);
  };

  const toggleCommentsPanel = () => {
    if (engagementPanel === 'comments') {
      setEngagementPanel(null);
    } else {
      setEngagementPanel('comments');
      setShowReactionPicker(false);
    }
  };

  const handleQuickReact = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (showReactionPicker) {
      setShowReactionPicker(false);
      return;
    }
    void handleToggleReaction(myReaction ? myReaction.id : DEFAULT_REACTION_ID);
  };

  const handleReactPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      suppressClickRef.current = true;
      setShowReactionPicker(true);
    }, LONG_PRESS_MS);
  };

  const handleReactPointerUp = () => clearLongPressTimer();
  const handleReactPointerLeave = () => clearLongPressTimer();

  const handleReactMouseEnter = () => {
    if (typeof window !== 'undefined' && window.matchMedia('(hover: hover)').matches) {
      clearHoverOpenTimer();
      hoverOpenTimerRef.current = window.setTimeout(() => {
        setShowReactionPicker(true);
      }, HOVER_OPEN_MS);
    }
  };

  const handleReactMouseLeave = () => clearHoverOpenTimer();

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCommentText.trim() || isSubmittingComment) return;
    setIsSubmittingComment(true);
    try {
      await addComment(post.id, newCommentText.trim());
      setNewCommentText('');
      setEngagementPanel('comments');
    } finally {
      setIsSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (deletingCommentId) return;
    setDeletingCommentId(commentId);
    try {
      await deleteComment(post.id, commentId);
    } finally {
      setDeletingCommentId(null);
    }
  };

  const handleLikeComment = async (commentId: string) => {
    if (likingCommentId) return;
    setLikingCommentId(commentId);
    try {
      await likeComment(post.id, commentId);
    } finally {
      setLikingCommentId(null);
    }
  };

  const appendEmojiToComment = (emoji: string) => {
    setNewCommentText((prev) => prev + emoji);
    commentInputRef.current?.focus();
  };

  return (
    <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
      <div className="flex flex-wrap items-center gap-2">
        {activeReactionChips.map((r) => {
          const chipActive = engagementPanel === 'reactions' && reactionTab === r.id;
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => handleChipClick(r.id)}
              className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] font-bold transition-colors ${
                chipActive
                  ? 'border-[#F6BBBB] bg-[#FFF1F1] text-[#C81E1E] dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200'
              }`}
              title={`See who reacted with ${r.label}`}
            >
              <span>{r.emoji}</span>
              <span className="tabular-nums">{r.count}</span>
            </button>
          );
        })}

        <div
          className="relative shrink-0"
          ref={pickerRef}
          onMouseEnter={handleReactMouseEnter}
          onMouseLeave={handleReactMouseLeave}
        >
          <button
            type="button"
            onClick={handleQuickReact}
            onPointerDown={handleReactPointerDown}
            onPointerUp={handleReactPointerUp}
            onPointerCancel={handleReactPointerUp}
            onPointerLeave={handleReactPointerLeave}
            className={`inline-flex items-center gap-1 rounded-md border-0 bg-transparent px-1.5 py-1 text-[12.5px] font-semibold transition-colors ${
              myReaction ? 'text-[#C81E1E]' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
            aria-label="React"
            title="Tap to Celebrate · Hold or hover for more"
          >
            {myReaction ? (
              <span className="text-base leading-none">{myReaction.emoji}</span>
            ) : (
              <SmilePlus className="h-4 w-4" />
            )}
            <span>React</span>
          </button>

          {showReactionPicker && (
            <div className="absolute bottom-full left-0 z-40 mb-2 flex items-center gap-0.5 rounded-full border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-panel">
              {AVAILABLE_REACTIONS.map((r) => {
                const mine = Boolean(reactions[userKeyFor(r.id)]);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => void handleToggleReaction(r.id)}
                    className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-lg transition-transform hover:scale-125 ${
                      mine
                        ? 'bg-brand-soft ring-1 ring-brand/30'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                    title={mine ? `Remove ${r.label}` : r.label}
                  >
                    {r.emoji}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={toggleCommentsPanel}
          className={`inline-flex shrink-0 items-center gap-1 rounded-md border-0 bg-transparent px-1.5 py-1 text-[12.5px] font-semibold transition-colors ${
            engagementPanel === 'comments'
              ? 'text-[#E11D1D]'
              : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <span>💬</span>
          <span>{commentsCount}</span>
        </button>

        <span className="flex-1" aria-hidden />

        {footerClock ? (
          <time
            dateTime={post.createdAt}
            className="inline-flex items-center gap-1 text-[11.5px] font-medium tabular-nums text-slate-400 dark:text-slate-500"
            aria-label={footerClockAria}
            title={footerClockAria}
          >
            <Clock className="h-3 w-3 shrink-0 opacity-70" aria-hidden />
            {footerClock}
          </time>
        ) : null}

        {canDeletePost ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDeletePost();
            }}
            className="cursor-pointer border-0 bg-transparent p-1 text-slate-300 transition-colors hover:text-slate-500 dark:text-slate-600 dark:hover:text-slate-400"
            title="Delete post"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      <CollapsePanel open={engagementPanel === 'reactions'}>
        <div className="overflow-hidden rounded-[14px] border border-slate-200 bg-white dark:border-slate-700 dark:bg-panel">
          <div className="flex flex-wrap items-center gap-2 px-3.5 pt-3">
            <h5 className="m-0 flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white">
              Reactions
              <small className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                {allReactors.length}
              </small>
            </h5>
            <button
              type="button"
              className="ml-auto border-0 bg-transparent text-lg leading-none text-slate-400 hover:text-slate-700"
              aria-label="Close reactions"
              onClick={() => setEngagementPanel(null)}
            >
              ✕
            </button>
          </div>
          <div className="mt-2 flex w-full border-b border-slate-200 dark:border-slate-700">
            {reactionTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setReactionTab(tab.id)}
                className={`flex-1 border-0 border-b-2 bg-transparent px-1.5 py-2 text-[12.5px] font-bold transition-colors ${
                  reactionTab === tab.id
                    ? 'border-slate-900 text-slate-900 dark:border-white dark:text-white'
                    : 'border-transparent text-slate-500'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <ul className="max-h-[300px] overflow-y-auto py-1">
            {filteredReactors.length === 0 ? (
              <li className="px-3.5 py-4 text-center text-xs text-slate-500">No reactions yet.</li>
            ) : (
              filteredReactors.map((person) => (
                <li key={person.key} className="flex items-center gap-3 border-b border-slate-100 px-3.5 py-2 last:border-b-0 dark:border-slate-800">
                  <span className="relative inline-flex shrink-0">
                    <UserAvatar name={person.name} avatar={person.avatar} size={44} />
                    <span
                      className="absolute -bottom-1 -right-1 flex h-[17px] w-[17px] items-center justify-center rounded-full bg-white text-[10px] shadow-[0_0_0_1px_#E7EBF2] dark:bg-panel dark:shadow-[0_0_0_1px_#334155]"
                      aria-hidden
                    >
                      {person.emoji}
                    </span>
                  </span>
                  <div className="min-w-0 flex flex-1 flex-col items-start gap-0.5">
                    <b className="text-[13.5px] font-bold text-slate-900 dark:text-white">
                      {person.name}
                    </b>
                    <em className="text-xs font-medium not-italic text-slate-500">{person.role}</em>
                  </div>
                  {person.reactedAt ? (
                    <span className="shrink-0 self-center text-xs text-slate-500 tabular-nums">
                      {formatRelativeTime(person.reactedAt)}
                    </span>
                  ) : null}
                </li>
              ))
            )}
          </ul>
        </div>
      </CollapsePanel>

      <CollapsePanel open={engagementPanel === 'comments'}>
        <div className="overflow-hidden rounded-[14px] border border-slate-200 bg-white dark:border-slate-700 dark:bg-panel">
          <div className="flex items-center gap-2 px-3.5 pt-3">
            <h5 className="m-0 flex items-center gap-1.5 text-sm font-bold text-slate-900 dark:text-white">
              Comments
              <small className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                {commentsCount}
              </small>
            </h5>
            <button
              type="button"
              className="ml-auto border-0 bg-transparent text-lg leading-none text-slate-400 hover:text-slate-700"
              aria-label="Close comments"
              onClick={() => setEngagementPanel(null)}
            >
              ✕
            </button>
          </div>
          <div className="max-h-[300px] overflow-y-auto">
            {commentsList.length === 0 ? (
              <p className="px-3.5 py-6 text-center text-xs text-slate-400">No comments yet.</p>
            ) : (
              commentsList.map((comm) => {
                const canDelete = canDeleteComment(comm, currentUser);
                return (
                  <div key={comm.id} className="flex gap-3 px-3.5 py-2.5">
                    <UserAvatar
                      name={comm.authorName}
                      avatar={comm.authorAvatar}
                      size={34}
                      className="mt-0.5 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-1">
                        <b className="text-[13px] font-bold text-slate-900 dark:text-white">
                          {comm.authorName}
                        </b>
                        <em className="text-xs font-medium not-italic text-slate-500 before:content-['·_']">
                          {displayStoredRole(comm.authorRole)}
                        </em>
                      </div>
                      <p className="mt-0.5 text-[13px] leading-snug text-slate-800 dark:text-slate-200">
                        {comm.content}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-3 text-[11.5px] text-slate-500">
                        <span>{formatCommentTime(comm.createdAt, comm.timestamp)}</span>
                        {canDelete ? (
                          <button
                            type="button"
                            disabled={deletingCommentId === comm.id}
                            onClick={() => void handleDeleteComment(comm.id)}
                            className="border-0 bg-transparent font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                          >
                            Delete
                          </button>
                        ) : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={likingCommentId === comm.id}
                      onClick={() => void handleLikeComment(comm.id)}
                      className={`shrink-0 border-0 bg-transparent text-base leading-none transition-colors ${
                        comm.userLiked ? 'text-[#E11D1D]' : 'text-slate-300 hover:text-slate-500'
                      }`}
                      title={comm.userLiked ? 'Unlike' : 'Like comment'}
                      aria-label={comm.userLiked ? 'Unlike comment' : 'Like comment'}
                    >
                      {comm.userLiked ? '♥' : '♡'}
                    </button>
                  </div>
                );
              })
            )}
          </div>
          <div className="flex justify-between px-4 pt-2">
            {COMMENT_QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="border-0 bg-transparent px-0.5 text-xl"
                onClick={() => appendEmojiToComment(emoji)}
                aria-label={`Insert ${emoji}`}
              >
                {emoji}
              </button>
            ))}
          </div>
          <form
            onSubmit={handleCommentSubmit}
            className="flex items-center gap-2.5 px-3.5 pb-3 pt-2"
          >
            <UserAvatar name={currentUser.name} avatar={currentUser.avatar} size={30} />
            <input
              ref={commentInputRef}
              type="text"
              value={newCommentText}
              onChange={(e) => setNewCommentText(e.target.value)}
              placeholder="Add a comment…"
              className="min-w-0 flex-1 border-0 bg-transparent text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={!newCommentText.trim() || isSubmittingComment}
              className={`shrink-0 border-0 bg-transparent text-[13px] font-bold transition-colors disabled:opacity-40 ${
                newCommentText.trim()
                  ? 'text-[#E11D1D]'
                  : 'text-[#F5A3A3] dark:text-red-900'
              }`}
            >
              {isSubmittingComment ? '…' : 'Post'}
            </button>
          </form>
        </div>
      </CollapsePanel>
    </div>
  );
}