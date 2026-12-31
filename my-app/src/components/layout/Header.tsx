'use client';

import React, { useState, useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Search, Bell, X, Megaphone, Users, Award, Briefcase, Sun, Moon, PanelLeft, LogOut } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { canAccessBothAppModules } from '../../lib/permissions';
import { usePeople } from '../../hooks/usePeople';
import { useRecords } from '../../hooks/useRecords';
import LoginAuthIcon from '../common/LoginAuthIcon';
import ModuleLauncher from './ModuleLauncher';
import UserAvatar from '../common/UserAvatar';
import NotificationsDropdown from './NotificationsDropdown';

export default function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const {
    sidebarCollapsed,
    isSidebarHovered,
    toggleSidebar,
    searchQuery,
    setSearchQuery,
    feedPosts,
    crmLeads,
    notificationsCount,
    clearNotifications,
    theme,
    toggleTheme,
    logout,
    currentUser,
  } = useApp();
  const { data: peopleData } = usePeople();
  const { data: recordsData } = useRecords();

  const isExpanded = !sidebarCollapsed || isSidebarHovered;

  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  // Keyboard shortcut: Cmd+K / Ctrl+K and Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setIsSearchFocused(true);
      } else if (e.key === 'Escape') {
        setIsSearchFocused(false);
        setIsNotifOpen(false);
        setIsProfileOpen(false);
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Close search and dropdowns on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchContainerRef.current && !searchContainerRef.current.contains(target)) {
        setIsSearchFocused(false);
      }
      if (notifRef.current && !notifRef.current.contains(target)) {
        setIsNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(target)) {
        setIsProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const getPageInfo = () => {
    if (pathname === '/leaderboards') return { module: 'HUB Velocity', title: 'Performance Leaderboards' };
    if (pathname === '/records') return { module: 'HUB Archive', title: 'Book of Records' };
    if (pathname === '/targets') return { module: 'HUB Operations', title: 'Operating Targets & Quotas' };
    if (pathname === '/people') return { module: 'HUB Directory', title: 'People & Directory' };
    if (pathname === '/announcements') return { module: 'HUB Broadcasts', title: 'Announcements' };
    if (pathname === '/notifications') return { module: 'HUB Alerts', title: 'Notifications' };
    if (pathname === '/crm-erp') return { module: 'Hows CRM', title: 'Lead Management' };
    if (pathname === '/insights') return { module: 'Hows CRM', title: 'CRM Insights' };
    if (pathname === '/design-erp') return { module: 'Hows Design', title: '3D Spatial Studio' };
    if (pathname === '/support/bugs') return { module: 'Support & QA', title: 'Bug Action Dashboard' };
    if (pathname === '/support/bugs/all') return { module: 'Support & QA', title: 'All Bug Reports' };
    if (pathname === '/support/bugs/reports') return { module: 'Support & QA', title: 'Reports' };
    if (pathname.startsWith('/support/bugs/')) return { module: 'Support & QA', title: 'Bug Detail' };
    if (pathname === '/support/my-bugs') return { module: 'Support & QA', title: 'My Bug Reports' };
    if (pathname.startsWith('/support/my-bugs/'))
      return { module: 'Support & QA', title: 'My Bug Detail' };
    return { module: 'HUB Live', title: 'Home Feed' };
  };

  const pageInfo = getPageInfo();
  const q = searchQuery.trim().toLowerCase();

  // Search Results aggregation
  const matchingAnnouncements = q
    ? feedPosts.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.content.toLowerCase().includes(q) ||
          p.author?.name.toLowerCase().includes(q)
      )
    : [];

  const matchingMembers = q
    ? (peopleData?.people || []).filter(
        (m) =>
          (m.name || '').toLowerCase().includes(q) ||
          (m.role || '').toLowerCase().includes(q) ||
          (m.department || '').toLowerCase().includes(q) ||
          (m.email || '').toLowerCase().includes(q)
      ).slice(0, 8)
    : [];

  const matchingRecords = q
    ? (recordsData?.individualRecords || []).filter(
        (r) =>
          (r.title || '').toLowerCase().includes(q) ||
          (r.holderName || '').toLowerCase().includes(q) ||
          (r.value || '').toLowerCase().includes(q)
      ).slice(0, 8)
    : [];

  const matchingLeads = q
    ? crmLeads.filter(
        (l) =>
          l.leadName.toLowerCase().includes(q) ||
          l.leadCode.toLowerCase().includes(q) ||
          l.owner.toLowerCase().includes(q)
      )
    : [];

  const totalResultsCount =
    matchingAnnouncements.length +
    matchingMembers.length +
    matchingRecords.length +
    matchingLeads.length;

  const handleSelectResult = (path: string) => {
    setIsSearchFocused(false);
    router.push(path);
  };

  return (
    <header
      className={`fixed top-0 right-0 z-30 h-16 bg-white dark:bg-[#0B1320] border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between px-6 transition-all duration-300 ease-in-out font-sans ${
        isExpanded ? 'left-[240px]' : 'left-[76px]'
      }`}
    >
      {/* Left: Sidebar Toggle + Breadcrumb Badge */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={toggleSidebar}
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <PanelLeft className="w-4 h-4" />
        </button>
        <span className="text-xs font-extrabold text-slate-900 dark:text-white uppercase tracking-wider font-sans">
          {pageInfo.module}
        </span>
        <span className="text-slate-300 dark:text-slate-600 text-xs font-bold">›</span>
        <div className="flex max-w-[42vw] items-center gap-1.5 truncate px-3 py-1 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 rounded-full text-xs font-bold border border-slate-200/80 dark:border-slate-700/60 sm:max-w-none">
          <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-sky-500" />
          <span className="truncate">{pageInfo.title}</span>
        </div>
      </div>

      {/* Center: Global Search Bar with Live Command Palette Dropdown */}
      <div ref={searchContainerRef} className="flex-1 max-w-md mx-6 relative">
        <div className="relative w-full">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Search HUB, members, records or leads... (⌘K)"
            value={searchQuery}
            onFocus={() => setIsSearchFocused(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setIsSearchFocused(true);
            }}
            className="w-full pl-10 pr-10 py-2 bg-slate-100/90 dark:bg-[#101E33] border border-slate-200/80 dark:border-slate-700/60 rounded-xl text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 transition-all font-sans"
          />
          {searchQuery && (
            <button
              onClick={() => {
                setSearchQuery('');
                searchInputRef.current?.focus();
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              title="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Global Search Results Dropdown Overlay */}
        {isSearchFocused && q.length > 0 && (
          <div className="absolute left-0 right-0 top-full mt-2 bg-white dark:bg-panel rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden z-50 animate-in fade-in duration-100 max-h-96 overflow-y-auto">
            <div className="px-4 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 font-semibold">
              <span>Found {totalResultsCount} matching {totalResultsCount === 1 ? 'item' : 'items'}</span>
              <span className="font-mono text-[10px] bg-slate-200 dark:bg-slate-700 px-1.5 py-0.5 rounded">ESC to close</span>
            </div>

            {totalResultsCount === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No results found for &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              <div className="p-2 space-y-3">
                {/* 1. Announcements & Posts */}
                {matchingAnnouncements.length > 0 && (
                  <div>
                    <div className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-rose-500">
                      <Megaphone className="w-3 h-3" />
                      <span>Announcements & Corridor Updates</span>
                    </div>
                    <div className="space-y-1">
                      {matchingAnnouncements.map((post) => (
                        <div
                          key={post.id}
                          onClick={() => handleSelectResult(post.type === 'announcement' ? '/announcements' : '/')}
                          className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition-colors"
                        >
                          <div className="min-w-0 pr-2">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: post.categoryColor }}
                              />
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                {post.title}
                              </p>
                            </div>
                            <p className="text-[11px] text-slate-400 truncate pl-4">
                              {post.content}
                            </p>
                          </div>
                          <span className="text-[10px] text-slate-400 shrink-0 font-medium">{post.commentsCount} comments</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 2. Team Members */}
                {matchingMembers.length > 0 && (
                  <div>
                    <div className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-500">
                      <Users className="w-3 h-3" />
                      <span>People & Directory</span>
                    </div>
                    <div className="space-y-1">
                      {matchingMembers.map((m) => (
                        <div
                          key={m.id}
                          onClick={() => handleSelectResult('/people')}
                          className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <UserAvatar name={m.name} avatar={m.avatar} size={24} />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                {m.name}
                              </p>
                              <p className="text-[10px] text-slate-400 truncate">
                                {m.role || 'Team'} • {m.department || m.branchId || 'HUB'}
                              </p>
                            </div>
                          </div>
                          <span className="text-[11px] font-mono font-bold text-slate-700 dark:text-slate-300 shrink-0">
                            {m.revenueFormatted || ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 3. Book of Records */}
                {matchingRecords.length > 0 && (
                  <div>
                    <div className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-500">
                      <Award className="w-3 h-3" />
                      <span>Book of Records</span>
                    </div>
                    <div className="space-y-1">
                      {matchingRecords.map((r) => (
                        <div
                          key={r.id}
                          onClick={() => handleSelectResult('/records')}
                          className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                              {r.title}
                            </p>
                            <p className="text-[10px] text-slate-400 truncate">
                              Record Holder: {r.holderName}
                              {r.department ? ` (${r.department})` : ''}
                            </p>
                          </div>
                          <span className="text-xs font-mono font-black text-amber-600 dark:text-amber-400 shrink-0">
                            {r.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 4. CRM Leads */}
                {matchingLeads.length > 0 && (
                  <div>
                    <div className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-indigo-500">
                      <Briefcase className="w-3 h-3" />
                      <span>CRM & Presales Leads</span>
                    </div>
                    <div className="space-y-1">
                      {matchingLeads.map((l) => (
                        <div
                          key={l.id}
                          onClick={() => handleSelectResult('/crm-erp')}
                          className="flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                              {l.leadName}
                            </p>
                            <p className="text-[10px] text-slate-400 truncate">
                              Code: {l.leadCode} • Owner: {l.owner}
                            </p>
                          </div>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-semibold shrink-0">
                            {l.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Action Controls: Module Switcher, Theme Toggle, Notifications, Login/Profile Icon */}
      <div className="flex items-center gap-2.5 shrink-0">
        {/* Module Switcher: CRM, Design, HR */}
        <ModuleLauncher />

        {/* Theme Toggle: Light and Dark Mode beside notifications */}
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className="w-9 h-9 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors border border-slate-200 dark:border-slate-700/60 flex items-center justify-center cursor-pointer shadow-xs"
        >
          {theme === 'dark' ? (
            <Moon className="w-4 h-4 text-sky-400 fill-sky-400/20" />
          ) : (
            <Sun className="w-4 h-4 text-amber-500 fill-amber-500/20" />
          )}
        </button>

        {/* Notifications Bell */}
        <div ref={notifRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setIsNotifOpen(!isNotifOpen);
              setIsProfileOpen(false);
            }}
            className={`w-9 h-9 rounded-xl transition-colors relative border flex items-center justify-center cursor-pointer shadow-xs ${
              isNotifOpen
                ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white border-slate-200 dark:border-slate-700/60'
            }`}
            title="Activity & Notifications"
          >
            <Bell className="w-4 h-4" />
            {notificationsCount > 0 && (
              <span className="absolute -top-1 -right-1 px-1.5 py-0.2 bg-brand text-white text-[9px] font-black rounded-full shadow-xs animate-in zoom-in-75 duration-150">
                {notificationsCount > 9 ? '9+' : notificationsCount}
              </span>
            )}
          </button>

          {/* Notifications Dropdown */}
          <NotificationsDropdown
            isOpen={isNotifOpen}
            onClose={() => setIsNotifOpen(false)}
          />
        </div>

        {/* Active User Avatar / Identity Profile Popover (Option A) */}
        <div ref={profileRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setIsProfileOpen(!isProfileOpen);
              setIsNotifOpen(false);
            }}
            className={`w-9 h-9 rounded-xl border flex items-center justify-center shadow-xs cursor-pointer transition-all ${
              isProfileOpen
                ? 'border-sky-500 ring-2 ring-sky-500/20 bg-sky-50/50 dark:bg-sky-950/30'
                : 'border-slate-200 dark:border-slate-700/60 bg-white dark:bg-slate-850 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title={`Account: ${currentUser?.name || 'User'}`}
            aria-expanded={isProfileOpen}
            aria-haspopup="true"
          >
            <LoginAuthIcon size={22} />
          </button>

          {/* User Profile Popover Card */}
          {isProfileOpen && (
            <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-panel rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-4 z-50 animate-in fade-in zoom-in-95 duration-150">
              {/* Profile Details */}
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 border border-slate-200 dark:border-slate-700/60">
                  <LoginAuthIcon size={26} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {currentUser?.name || 'Authorized User'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {currentUser?.email || 'user@hubinterior.com'}
                  </p>
                </div>
              </div>

              {/* Badges / Status */}
              <div className="flex flex-wrap items-center gap-1.5 mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80">
                {currentUser?.role && (
                  <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-md bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 border border-sky-200 dark:border-sky-800/50">
                    {currentUser.role}
                  </span>
                )}
                {canAccessBothAppModules(currentUser) ? (
                  <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    CRM + Design
                  </span>
                ) : currentUser?.department ? (
                  <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {currentUser.department}
                  </span>
                ) : null}
                <span className="ml-auto flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Active
                </span>
              </div>

              {/* Divider */}
              <div className="my-3 border-t border-slate-100 dark:border-slate-800" />

              {/* Sign out Action Button */}
              <button
                type="button"
                onClick={() => {
                  setIsProfileOpen(false);
                  logout();
                  router.push('/login');
                }}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer group border border-transparent hover:border-rose-200 dark:hover:border-rose-900/40"
              >
                <div className="flex items-center gap-2">
                  <LogOut className="w-4 h-4 text-rose-500 group-hover:translate-x-0.5 transition-transform" />
                  <span>Sign out</span>
                </div>
                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-normal">End session</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

