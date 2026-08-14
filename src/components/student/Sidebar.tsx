'use client';

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { GraduationCap, ChevronUp, ChevronDown, ChevronLeft, ChevronRight, LogOut, Settings, HelpCircle } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import ChatHistoryPanel, { type Chat } from './ChatHistoryPanel';

// Persisted resize preference — same localStorage-preference convention
// as Composer.tsx's PREFERRED_MODEL_KEY / ThemeProvider's 'accent' key.
// Exported so ChatPage.tsx's mount effect can read the same key when
// initializing sidebarWidth, rather than duplicating the string and
// risking the two drifting apart.
export const SIDEBAR_WIDTH_KEY = 'veridan-sidebar-width';
export const MIN_SIDEBAR_WIDTH = 220;
export const MAX_SIDEBAR_WIDTH = 480;
// Sized so the collapsed logo row can use the EXACT same left padding
// (20px) and logo-to-neighbor gap (12px) as the expanded header's logo
// row below, rather than its own smaller/centered values — otherwise the
// logo itself shifts horizontally the instant the sidebar toggles (see
// the collapsed rail's comment below for why that matters). 20 (padding)
// + 40 (logo) + 12 (gap) + 14 (chevron) + 20 (matching right padding).
const COLLAPSED_WIDTH = 106;

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

interface SidebarProps {
  activeChat?: string;
  onNewChat: () => void;
  onSelectChat: (id: string) => void;
  onHowToUse: () => void;
  chats: Chat[];
  collapsed: boolean;
  onCollapsedChange: (v: boolean) => void;
  width: number;
  onWidthChange: (w: number) => void;
}

export default function Sidebar({
  activeChat,
  onNewChat,
  onSelectChat,
  onHowToUse,
  chats,
  collapsed,
  onCollapsedChange,
  width,
  onWidthChange,
}: SidebarProps) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  // Drag start snapshot for the resize handle — a plain ref, not state,
  // since pointermove firing state updates on itself would be pointless
  // churn; only onWidthChange (which lives in ChatPage) needs to trigger
  // a re-render. Same pointer-capture drag pattern as WritingCanvas.tsx.
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);

  // Text in the expanded view (chat titles, "Veridan", the profile name)
  // has a natural width wider than the collapsed rail's COLLAPSED_WIDTH —
  // while the container is animating from that width up to its full
  // width, rendering that text at full opacity lets it visibly wrap/reflow mid-transition before
  // settling. `contentRevealed` keeps it invisible for exactly the width
  // transition's duration, then fades it in once the container has
  // already reached its final width, so there's nothing narrower than the
  // text left for it to wrap against. Starts true when mounting already
  // expanded (no transition to wait out, so no reason to flash hidden).
  const [contentRevealed, setContentRevealed] = useState(!collapsed);
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (collapsed) {
      setContentRevealed(false);
      return;
    }
    setContentRevealed(false);
    // Slightly longer than the 0.25s width transition so it never fires
    // early on a slow frame and reveals text a beat before the container
    // has actually finished growing.
    const timer = setTimeout(() => setContentRevealed(true), 260);
    return () => clearTimeout(timer);
  }, [collapsed]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Collapsing unmounts the profile menu entirely — closing it up front
  // means it can't reappear pre-opened the moment the sidebar is
  // re-expanded from a stale profileOpen=true left over from before.
  useEffect(() => {
    if (collapsed) setProfileOpen(false);
  }, [collapsed]);

  if (!user) return null;

  const initials = user.name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  async function handleSignOut() {
    await logout();
    router.replace('/login');
  }

  function handleResizePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startWidth: width };
  }

  function handleResizePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    const delta = e.clientX - dragRef.current.startX;
    onWidthChange(clamp(dragRef.current.startWidth + delta, MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH));
  }

  // pointerup and pointercancel end the drag identically (same
  // reasoning as WritingCanvas.tsx's endStroke) — an interrupted drag
  // still lands on a valid, clamped width rather than getting stuck.
  // Persists to localStorage here only, not on every pointermove, to
  // avoid hammering it during the drag.
  function handleResizePointerEnd(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    const delta = e.clientX - dragRef.current.startX;
    const next = clamp(dragRef.current.startWidth + delta, MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH);
    dragRef.current = null;
    onWidthChange(next);
    window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(next));
  }

  return (
    <aside
      onClick={collapsed ? () => onCollapsedChange(false) : undefined}
      style={{
        width: collapsed ? COLLAPSED_WIDTH : width,
        // Constant regardless of collapsed state (rather than tracking
        // the live width) so it never fights the width transition below
        // — it's always <= both the collapsed width and MIN_SIDEBAR_WIDTH,
        // so it never forces a jump mid-animation the way animating it
        // to match `width` would.
        minWidth: COLLAPSED_WIDTH,
        height: '100%',
        background: '#ebebeb',
        borderRight: '1px solid rgba(0,0,0,0.08)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        position: 'relative',
        flexShrink: 0,
        transition: 'width 0.25s ease',
        cursor: collapsed ? 'pointer' : 'default',
      }}
    >
      {collapsed ? (
        // Collapsed rail — logo + right-arrow (expand affordance, mirrors
        // the left-arrow collapse control in the expanded header below)
        // side by side, spacer, help, avatar. Everything else (new-chat/
        // chat-list/labels, profile name/settings/sign-out) is unmounted,
        // not hidden, while collapsed. No per-icon onClick here except
        // help: the whole rail is one click target (the <aside> above)
        // that expands, and each icon's own specific behavior only kicks
        // back in once already expanded — help is the one exception,
        // since it has to keep working (and NOT also expand the rail)
        // even while collapsed. See its onClick below for how it opts out
        // of the rail's expand-on-click via stopPropagation.
        //
        // Fixed width (not flex-stretched to the parent's own currently-
        // animating width) is what actually makes the collapse feel
        // smooth: without it, this column stretches to match the <aside>
        // mid-transition, and alignItems: 'center' then re-centers the
        // icons at every frame as that width shrinks — a visible sideways
        // slide layered on top of the width animation. Pinning this
        // column to its final COLLAPSED_WIDTH up front means the icons
        // never move at all; only the panel's edge animates past them.
        <div
          style={{
            width: COLLAPSED_WIDTH,
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            minHeight: 0,
          }}
        >
          {/* Logo + expand chevron. alignSelf: 'stretch' overrides the
              column's own alignItems: 'center' for just this row — it
              needs to span the full COLLAPSED_WIDTH so its 20px left
              padding lands at a fixed, absolute distance from the
              sidebar's left edge, matching the expanded header's own
              20px left padding below pixel-for-pixel. The centered
              layout this replaced instead placed the logo at an offset
              that depended on this row's total content width, which
              differs from the expanded header's — so the logo visibly
              snapped sideways the instant the sidebar toggled, before
              the width transition even started. Same reasoning for the
              12px gap here matching the expanded header's gap: it's not
              what positions the logo, but keeping it identical too means
              nothing about this row's spacing differs from the expanded
              one it's about to be swapped for. */}
          <div
            style={{
              alignSelf: 'stretch',
              padding: '24px 20px 16px',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                background: 'var(--acc)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <GraduationCap size={20} color="white" strokeWidth={2} />
            </div>
            <ChevronRight size={14} color="#999" style={{ flexShrink: 0 }} />
          </div>

          <div style={{ flex: 1 }} />

          <div
            role="button"
            tabIndex={0}
            title="How to use"
            aria-label="How to use"
            onClick={(e) => {
              // Help has its own action (opening the how-to-use view) even
              // while collapsed — it must not also trigger the rail's
              // expand-on-click handler on the <aside> above, so the click
              // is stopped here before it can bubble.
              e.stopPropagation();
              onHowToUse();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.stopPropagation();
                e.preventDefault();
                onHowToUse();
              }
            }}
            style={{ paddingBottom: 14, cursor: 'pointer', display: 'flex' }}
          >
            <HelpCircle size={18} color="#999" strokeWidth={1.75} />
          </div>

          {/* alignSelf: 'stretch' (like the logo row above) so this
              borderTop spans the full rail width — the same divider the
              expanded view has between "How to use Veridan" and the
              profile row (ChatHistoryPanel.tsx's own borderTop + this
              file's bottom-footer borderTop, both `rgba(0,0,0,0.08)`).
              Without it, the help icon and avatar just sit stacked with
              plain padding and no visual split, unlike the expanded
              footer they're standing in for while collapsed. */}
          <div
            style={{
              alignSelf: 'stretch',
              borderTop: '1px solid rgba(0,0,0,0.08)',
              paddingTop: 12,
              paddingBottom: 20,
              display: 'flex',
              justifyContent: 'center',
            }}
          >
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                background: '#d8d8d8',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 10.5,
                fontWeight: 600,
                color: '#555',
                flexShrink: 0,
                letterSpacing: '0.02em',
              }}
            >
              {initials}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Logo/nav/chat-list content, wrapped together so it can fade
              in as a unit — see contentRevealed above for why: at full
              opacity throughout the width transition, "Veridan" and the
              chat titles below are wider than the still-animating
              container and visibly wrap, then un-wrap, as it grows.
              Keeping this invisible until the transition has settled
              means there's never a moment where it's rendered narrower
              than its natural width. The resize handle further below is
              deliberately outside this wrapper — it has no text to
              reflow, so there's no reason to delay it too. */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              flex: 1,
              minHeight: 0,
              opacity: contentRevealed ? 1 : 0,
              transition: 'opacity 0.15s ease',
            }}
          >
          {/* Logo + manual collapse control */}
          <div
            style={{
              padding: '24px 20px 16px',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                background: 'var(--acc)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <GraduationCap size={20} color="white" strokeWidth={2} />
            </div>
            <span
              style={{
                fontSize: 20,
                fontWeight: 700,
                color: '#111',
                flex: 1,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              Veridan
            </span>
            <button
              onClick={() => onCollapsedChange(true)}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 26,
                height: 26,
                borderRadius: 7,
                border: 'none',
                background: 'transparent',
                color: '#999',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <ChevronLeft size={16} />
            </button>
          </div>

          {/* New chat + recent chats + help — shared with the teacher's
              "try it as a student" chatbot tab, see ChatHistoryPanel. */}
          <div style={{ flex: 1, minHeight: 0 }}>
            <ChatHistoryPanel
              activeChat={activeChat}
              onNewChat={onNewChat}
              onSelectChat={onSelectChat}
              onHowToUse={onHowToUse}
              chats={chats}
            />
          </div>
          </div>

          {/* Resize handle — right edge, only interactive while expanded.
              Direct 1:1 pointer tracking on move (no transition), same
              pointer-capture drag pattern as WritingCanvas.tsx. */}
          <div
            onPointerDown={handleResizePointerDown}
            onPointerMove={handleResizePointerMove}
            onPointerUp={handleResizePointerEnd}
            onPointerCancel={handleResizePointerEnd}
            style={{
              position: 'absolute',
              top: 0,
              right: -3,
              width: 6,
              height: '100%',
              cursor: 'col-resize',
              touchAction: 'none',
              zIndex: 10,
            }}
          />
        </>
      )}

      {/* Bottom — unmounted while collapsed (see above). Fades in with
          the same contentRevealed gate as the logo/chat-list content
          above, for the same reason: the profile name text is wider than
          the rail mid-transition. */}
      {!collapsed && (
      <div
        style={{
          borderTop: '1px solid rgba(0,0,0,0.08)',
          padding: '8px 8px 12px',
          opacity: contentRevealed ? 1 : 0,
          transition: 'opacity 0.15s ease',
        }}
      >
        {/* Profile row with popup menu */}
        <div ref={profileRef} style={{ position: 'relative' }}>
          {/* Profile popup menu */}
          {profileOpen && (
            <div
              style={{
                position: 'absolute',
                bottom: 'calc(100% + 6px)',
                left: 0,
                right: 0,
                background: '#fff',
                border: '1px solid rgba(0,0,0,0.1)',
                borderRadius: 10,
                boxShadow: '0 4px 20px rgba(0,0,0,0.12)',
                overflow: 'hidden',
                zIndex: 200,
              }}
            >
              <Link
                href="/settings"
                onClick={() => setProfileOpen(false)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 14px',
                  fontSize: 13.5,
                  color: '#111',
                  textDecoration: 'none',
                  borderBottom: '1px solid rgba(0,0,0,0.05)',
                }}
              >
                <Settings size={15} color="#888" strokeWidth={1.75} />
                Settings
              </Link>
              <button
                onClick={handleSignOut}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 14px',
                  fontSize: 13.5,
                  color: '#c0392b',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <LogOut size={15} strokeWidth={1.75} />
                Sign out
              </button>
            </div>
          )}

          <button
            onClick={() => setProfileOpen((o) => !o)}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '8px 12px',
              borderRadius: 8,
              border: 'none',
              background: profileOpen ? 'rgba(0,0,0,0.04)' : 'transparent',
              cursor: 'pointer',
            }}
          >
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                background: '#d8d8d8',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 10.5,
                fontWeight: 600,
                color: '#555',
                flexShrink: 0,
                letterSpacing: '0.02em',
              }}
            >
              {initials}
            </div>
            <span
              style={{
                fontSize: 13.5,
                color: '#111',
                fontWeight: 500,
                flex: 1,
                textAlign: 'left',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {user.name}
            </span>
            {profileOpen ? (
              <ChevronDown size={14} color="#999" />
            ) : (
              <ChevronUp size={14} color="#999" />
            )}
          </button>
        </div>
      </div>
      )}
    </aside>
  );
}
