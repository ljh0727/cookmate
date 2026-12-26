function Dish({ category }: { category?: string }) {
  switch (category) {
    case '早餐':
      return (
        <g transform="rotate(-8 90 62)">
          <ellipse cx="89" cy="65" rx="61" ry="38" className="fill-surface" />
          <ellipse cx="89" cy="64" rx="51" ry="30" opacity=".4" />
          <path d="M52 66q-4-14 17-18 11-16 31-6 21-4 22 14 17 17-9 24-7 12-24 4-14 11-27-4-17-1-10-14Z" className="fill-surface" />
          <ellipse cx="89" cy="62" rx="17" ry="14" className="fill-accent" />
          <path d="M78 60q2-6 9-6" className="stroke-surface" />
        </g>
      )
    case '甜点':
      return (
        <g transform="rotate(4 90 60)">
          <path d="M39 59q51-18 76-24 17 4 25 20v41l-101 3Z" className="fill-surface" />
          <path d="m39 76 101-6v10L39 85Z" className="fill-accent" />
          <path d="M39 59q58 2 101-4M86 39q-9-11 3-17t18 8q2 9-7 14Z" className="fill-accent" />
          <path d="M98 26q0-17 15-20" />
          <path d="M50 91h78" opacity=".45" />
        </g>
      )
    case '汤羹':
      return (
        <g>
          <path d="M35 55q9 42 39 43v5h32v-5q32-4 39-43Z" className="fill-surface" />
          <ellipse cx="90" cy="55" rx="55" ry="13" className="fill-accent" />
          <path d="M54 58q8-10 18-2m19-3 4 3m-13 0-2 4" className="stroke-surface" />
          <path d="M105 60l34-38q8-8 11-1t-8 14l-28 25" className="fill-surface" />
          <path d="M69 34q-9-6-2-12t-1-9m22 18q-8-5-2-13t-1-11m21 24q-4-4 1-8t0-8M48 75q38 14 84-1" />
        </g>
      )
    default:
      return (
        <g transform="rotate(-5 90 65)">
          <path d="M58 47 40 21q-6-7-10-1t6 13l15 17" className="fill-accent" />
          <path d="M43 62Q10 49 25 73l19 5m92-16q33-13 18 11l-19 5" />
          <path d="M39 57q1 41 21 43 27 3 62-1 15-1 18-42Z" className="fill-surface" />
          <path d="M44 67q43 5 91-1" opacity=".5" />
          <path d="M40 56q8-19 49-20 39-1 51 20-46 7-100 0Z" className="fill-surface" />
          <path d="M80 36q-6-13 9-13 16-1 12 13Z" className="fill-accent" />
          <path d="M80 81q0-9 9-4 10-7 10 2 0 4-10 11-9-5-9-9" className="fill-accent stroke-accent" />
          <path d="M119 28q-6-6 1-12t2-11m10 27q-3-4 2-8t2-8M60 29q-5-4 0-9t-1-10" strokeWidth="2.5" />
        </g>
      )
  }
}

export function RecipeSketch({ className, category }: { className: string; category?: string }) {
  return (
    <svg viewBox="0 0 180 120" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="90" cy="102" rx="68" ry="6" fill="currentColor" opacity=".1" stroke="none" />
      <Dish category={category} />
      <path d="m14 40 9 3m-3-13 6 6m127 5 7-8m-3 15 10-3" className="stroke-accent" />
    </svg>
  )
}
