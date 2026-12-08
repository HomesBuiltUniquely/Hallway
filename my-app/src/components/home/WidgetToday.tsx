'use client';

import TodayCalendar from './TodayCalendar';

export default function WidgetToday({
  variant = 'default',
}: {
  variant?: 'default' | 'homeRail';
}) {
  return <TodayCalendar compactRail={variant === 'homeRail'} />;
}
