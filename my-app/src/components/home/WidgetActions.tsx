'use client';

import MyActions from './MyActions';

export default function WidgetActions({
  variant = 'default',
}: {
  variant?: 'default' | 'homeRail';
}) {
  return (
    <div className="shrink-0">
      <MyActions compactRail={variant === 'homeRail'} />
    </div>
  );
}
