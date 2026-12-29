import { NavLink } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Overlay } from '../components/Overlay';
import { MAIN, MOMENTS, PHONE, SECOND, SETTINGS, type NavItem } from './nav';

const GROUPS: NavItem[][] = [[...MAIN.filter((item) => !PHONE.includes(item)), ...SECOND], MOMENTS, [SETTINGS]];

/** On a phone: every page the bottom bar has no room for. */
export function MoreSheet({ onClose }: { onClose: () => void }) {
  return (
    <Overlay label="More" onClose={onClose}>
      <nav aria-label="More pages" className="divide-y divide-line px-2 pb-3 dark:divide-edge">
        {GROUPS.map((group) => (
          <ul key={group[0].to} className="py-1">
            {group.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  onClick={onClose}
                  className={({ isActive }) => `flex min-h-12 items-center gap-3 rounded-lg px-3 ${isActive ? 'bg-paper font-medium dark:bg-wash/30' : ''}`}
                >
                  <Icon name={item.icon} className="h-5 w-5 text-ink-muted" />
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        ))}
      </nav>
    </Overlay>
  );
}
