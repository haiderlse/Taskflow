import { Link } from 'react-router-dom';
import { contextOf } from '../../shared/exec/week';
import type { TodayMode } from '../../shared/exec/today';
import type { Settings } from '../../shared/exec/schemas';
import type { DayView, MustShip } from '../../shared/exec/todaySchemas';
import { BuildCard } from './BuildCard';
import { ChooseMustShip } from './ChooseMustShip';
import { MustShipCard } from './MustShipCard';
import { TomorrowCard } from './TomorrowCard';
import { CARD, HERO_TITLE, OVERLINE, PRIMARY } from '../ui';

type Props = { mode: TodayMode; view: DayView; settings: Settings; tomorrow: { date: string; mustShip: MustShip | null } | null };

/** The one card this moment needs (spec C "Today is time-aware", first matching row). */
export function PrimaryCard({ mode, view, settings, tomorrow }: Props) {
  const active = (view.week?.outcomes ?? []).filter((outcome) => outcome.slot !== null && outcome.status === 'active');
  const work = active.filter((outcome) => contextOf(outcome.category) === 'work');
  const primary = mode.primary;
  if (primary.kind === 'build') {
    return (
      <BuildCard
        mustShip={view.buildMustShip}
        date={view.date}
        outcomes={active.filter((outcome) => contextOf(outcome.category) === 'build')}
        outcome={active.find((outcome) => contextOf(outcome.category) === 'build') ?? null}
        block={settings.buildBlocks.find((block) => block.weekday === mode.clock.weekday) ?? null}
        tomorrow={view.day?.shutdownAt ? tomorrow?.mustShip?.title ?? null : null}
        live={view.blocks.find((block) => block.startedAt !== null && block.endedAt === null) ?? null}
      />
    );
  }
  if (primary.kind === 'tomorrow') return tomorrow ? <TomorrowCard date={tomorrow.date} mustShip={tomorrow.mustShip} /> : null;
  if (primary.kind === 'choose') return <ChooseMustShip date={view.date} outcomes={work} />;
  if (primary.kind === 'resume') {
    return (
      <section aria-label="Focus" className={`${CARD} space-y-2 md:p-6`}>
        <p className={OVERLINE}>Deep work in progress</p>
        {view.mustShip && <h2 className={HERO_TITLE}>{view.mustShip.title}</h2>}
        <Link to="/focus" className={PRIMARY}>Resume focus</Link>
      </section>
    );
  }
  if (!view.mustShip) return null;
  const outcome = (view.week?.outcomes ?? []).find((candidate) => candidate.id === view.mustShip?.outcomeId) ?? null;
  return <MustShipCard mustShip={view.mustShip} outcome={outcome} outcomes={work} settings={settings} mode={primary.kind} />;
}
