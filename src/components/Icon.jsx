// Line icons from the approved prototype (24px viewBox, 1.8px stroke,
// round caps/joins, stroke currentColor). No emojis anywhere in the UI.
const PATHS = {
  home: <path d="M3 11l9-8 9 8M5 10v10h14V10" />,
  rec: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" />,
  bill: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M3 10h18" /></>,
  set: <path d="M4 8h14l-3-3M20 16H6l3 3" />,
  mon: <path d="M4 20V10M10 20V4M16 20v-8M22 20H2" />,
  grp: <><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.4" /><path d="M3 19c0-3 3-5 6-5s6 2 6 5M16 14c3 0 5 2 5 5" /></>,
  cam: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  up: <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />,
  bolt: <path d="M13 3L5 14h6l-1 7 8-11h-6z" />,
  drop: <path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z" />,
  wifi: <><path d="M3 9a14 14 0 0 1 18 0M6 12.5a10 10 0 0 1 12 0M9 16a5.5 5.5 0 0 1 6 0" /><circle cx="12" cy="19" r="0.6" /></>,
  fuel: <path d="M5 20V5h9v15M4 20h11M14 9h3l2 2v6a1.5 1.5 0 0 1-3 0v-3h-2M7 9h5" />,
  alert: <path d="M12 4l9 16H3zM12 10v4M12 17.2v.1" />,
  leave: <path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />,
};

export default function Icon({ name, size, className = 'ic' }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
