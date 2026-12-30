import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { isEditableTarget } from '../lib/keys';

export const SEARCH_ID = 'task-search';

/** A bare `/` anywhere, except while typing, goes to the one search box: the one on Tasks. */
export function SearchShortcut() {
  const navigate = useNavigate();
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || isEditableTarget(event.target)) return;
      event.preventDefault();
      const box = document.getElementById(SEARCH_ID);
      if (box) box.focus();
      else void navigate('/tasks', { state: { search: true } });
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [navigate]);
  return null;
}
