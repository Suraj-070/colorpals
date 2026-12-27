const PATHS = {
  back: 'M15 5l-7 7 7 7',
  undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 0 1 6 6',
  redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 0 0-6 6',
  clear: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  save: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  share: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M17 7v6M14 10h6',
  lines: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  mode: 'M4 8h13l-3-3M20 16H7l3 3',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
  brush: 'M14 4l6 6-8 8-6-6zM6 12c-2 1-2 4-3 8 4-1 7-1 9-2',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z',
  mirror: 'M12 3v18M8 7l-5 5 5 5zM16 7l5 5-5 5z',
  layers: 'M12 4l9 5-9 5-9-5zM4 14l8 5 8-5',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  book: 'M12 6c-2-2-5-2-8-1v13c3-1 6-1 8 1 2-2 5-2 8-1V5c-3-1-6-1-8 1zM12 6v13',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c2 .8 3 2.800 3 5.5',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  pencil: 'M3 21l2-6L16 4a2 2 0 0 1 4 4L9 19zM14 6l4 4M5 15l4 4',
  pen: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  marker: 'M9 14l8-9 3 3-9 8zM9 14l-3 4h6l2-2M4 21h16',
  type: 'M5 7V5h14v2M12 5v14M9 19h6',
  eraser: 'M8 19l-4-4 10-10 6 6-8 8zM9 10l6 6M8 19h12',
  shapes: 'M4 13h7v7H4zM17 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 9l4-6 4 6z',
  sticker: 'M12 3l2.7 5.8 6.3.8-4.6 4.4 1.200 6.300L12 17.200l-5.600 3.100 1.200-6.300L3 9.600l6.300-.8z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16.5 16.5L21 21',
}

export function Icon({ name, className = 'h-5 w-5' }: { name: keyof typeof PATHS; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  )
}
