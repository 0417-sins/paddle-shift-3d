import React from 'react';
import { RankTierId } from '../career/careerSystem';

export interface IconProps {
  size?: number;
  className?: string;
  color?: string;
}

export const BoltIcon: React.FC<IconProps> = ({
  size = 18,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M13.5 2L4.5 13.5H11.5L10.5 22L19.5 10.5H12.5L13.5 2Z"
      fill="currentColor"
    />
  </svg>
);

export const TrophyIcon: React.FC<IconProps> = ({
  size = 18,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M6 3H18V8C18 11.3137 15.3137 14 12 14C8.68629 14 6 11.3137 6 8V3Z"
      stroke="currentColor"
      strokeWidth="2"
      fill="currentColor"
      fillOpacity="0.2"
    />
    <path
      d="M6 5H3V7.5C3 9.433 4.567 11 6.5 11M18 5H21V7.5C21 9.433 19.433 11 17.5 11M12 14V18M8 21H16M9 18H15V21H9V18Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const CrownIcon: React.FC<IconProps> = ({
  size = 16,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M3 18L5 7L9.5 11.5L12 5L14.5 11.5L19 7L21 18H3Z"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
  </svg>
);

export const StarIcon: React.FC<IconProps & { filled?: boolean }> = ({
  size = 16,
  filled = true,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M12 2.5L14.9 8.4L21.4 9.3L16.7 13.9L17.8 20.4L12 17.3L6.2 20.4L7.3 13.9L2.6 9.3L9.1 8.4L12 2.5Z"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
  </svg>
);

export const TargetIcon: React.FC<IconProps> = ({
  size = 18,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.9" />
    <circle cx="12" cy="12" r="5" stroke="currentColor" strokeWidth="1.9" />
    <circle cx="12" cy="12" r="2" fill="currentColor" />
  </svg>
);

export const PaddleIcon: React.FC<IconProps> = ({
  size = 18,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <rect
      x="6"
      y="2.5"
      width="12"
      height="14"
      rx="5"
      stroke="currentColor"
      strokeWidth="2"
      fill="currentColor"
      fillOpacity="0.16"
    />
    <path
      d="M10.5 16.5H13.5V21.5H10.5V16.5Z"
      fill="currentColor"
    />
    <circle cx="10" cy="8" r="1" fill="currentColor" />
    <circle cx="14" cy="8" r="1" fill="currentColor" />
    <circle cx="12" cy="11.5" r="1" fill="currentColor" />
  </svg>
);

export const StadiumIcon: React.FC<IconProps> = ({
  size = 18,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M3 9L12 4L21 9L12 14L3 9Z"
      stroke="currentColor"
      strokeWidth="1.9"
      fill="currentColor"
      fillOpacity="0.16"
    />
    <path
      d="M3 13.5L12 18.5L21 13.5M7.5 6.5L16.5 11.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

export const ShieldIcon: React.FC<IconProps> = ({
  size = 16,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M12 2.5L4.5 5.8V11.5C4.5 16.5 7.7 20.8 12 22C16.3 20.8 19.5 16.5 19.5 11.5V5.8L12 2.5Z"
      stroke="currentColor"
      strokeWidth="1.9"
      fill="currentColor"
      fillOpacity="0.22"
    />
  </svg>
);

export const BookIcon: React.FC<IconProps> = ({
  size = 18,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M4 5.5C4 4.4 4.9 3.5 6 3.5H11.5V19.5H6C4.9 19.5 4 20.4 4 21.5V5.5ZM20 5.5C20 4.4 19.1 3.5 18 3.5H12.5V19.5H18C19.1 19.5 20 20.4 20 21.5V5.5Z"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
  </svg>
);

export const MedalIcon: React.FC<IconProps> = ({
  size = 18,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <circle
      cx="12"
      cy="14.5"
      r="6"
      stroke="currentColor"
      strokeWidth="1.9"
      fill="currentColor"
      fillOpacity="0.18"
    />
    <path
      d="M8.5 9L6 3H10.5L12 7L13.5 3H18L15.5 9"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
  </svg>
);

export const GearIcon: React.FC<IconProps> = ({
  size = 18,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="3.3" stroke="currentColor" strokeWidth="1.9" />
    <path
      d="M12 2.8V5.2M12 18.8V21.2M2.8 12H5.2M18.8 12H21.2M5.5 5.5L7.2 7.2M16.8 16.8L18.5 18.5M18.5 5.5L16.8 7.2M7.2 16.8L5.5 18.5"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
  </svg>
);

export const CubeIcon: React.FC<IconProps> = ({
  size = 18,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M12 2.5L20.5 7.3V16.7L12 21.5L3.5 16.7V7.3L12 2.5Z"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path
      d="M3.5 7.3L12 12.1L20.5 7.3M12 12.1V21.5"
      stroke="currentColor"
      strokeWidth="1.8"
    />
  </svg>
);

export const VolumeIcon: React.FC<IconProps & { muted?: boolean }> = ({
  size = 18,
  muted = false,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M4 9.5H8L13.5 5V19L8 14.5H4V9.5Z"
      fill="currentColor"
      fillOpacity="0.25"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    {muted ? (
      <path
        d="M17 9.5L21 14.5M21 9.5L17 14.5"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    ) : (
      <path
        d="M16.5 8.8C17.7 9.7 18.4 10.8 18.4 12C18.4 13.2 17.7 14.3 16.5 15.2M19 6.2C20.9 7.7 22 9.7 22 12C22 14.3 20.9 16.3 19 17.8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    )}
  </svg>
);

export const DiceIcon: React.FC<IconProps> = ({
  size = 16,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <rect
      x="3.5"
      y="3.5"
      width="17"
      height="17"
      rx="3.5"
      stroke="currentColor"
      strokeWidth="1.9"
    />
    <circle cx="8.5" cy="8.5" r="1.4" fill="currentColor" />
    <circle cx="15.5" cy="8.5" r="1.4" fill="currentColor" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" />
    <circle cx="8.5" cy="15.5" r="1.4" fill="currentColor" />
    <circle cx="15.5" cy="15.5" r="1.4" fill="currentColor" />
  </svg>
);

export const BackArrowIcon: React.FC<IconProps> = ({
  size = 16,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M15 5L8 12L15 19M8.5 12H20"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const CameraIcon: React.FC<IconProps> = ({
  size = 16,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <rect
      x="3"
      y="6.5"
      width="13.5"
      height="11"
      rx="2"
      stroke="currentColor"
      strokeWidth="1.9"
    />
    <path
      d="M16.5 10L21 7.5V16.5L16.5 14V10Z"
      fill="currentColor"
    />
  </svg>
);

/** 标志性 40 孔荧光黄绿潮玩匹克球矢量徽标 */
export const PickleballSvg: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 28, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 40 40"
    fill="none"
    className={`pickleball-toy-svg ${className}`.trim()}
    aria-hidden="true"
  >
    <circle
      cx="20"
      cy="20"
      r="17.5"
      fill="#C9FF2E"
      stroke="#10203A"
      strokeWidth="3"
    />
    <path
      d="M9 12C12 7.8 17.5 6 23.5 7.2"
      stroke="#FFFFFF"
      strokeWidth="2.6"
      strokeLinecap="round"
      opacity="0.85"
    />
    <circle cx="14" cy="15" r="2.2" fill="#10203A" />
    <circle cx="22" cy="13" r="2.1" fill="#10203A" />
    <circle cx="28" cy="18.5" r="2.1" fill="#10203A" />
    <circle cx="19.5" cy="21" r="2.4" fill="#10203A" />
    <circle cx="12" cy="23.5" r="2" fill="#10203A" />
    <circle cx="25.5" cy="26.5" r="2.1" fill="#10203A" />
    <circle cx="17.5" cy="29.5" r="2" fill="#10203A" />
  </svg>
);

/** 五阶竞技段位珐琅徽章 */
export const RankCrestSvg: React.FC<{
  tier: RankTierId;
  size?: number;
  className?: string;
}> = ({ tier, size = 34, className = '' }) => {
  const palette: Record<
    RankTierId,
    { c1: string; c2: string; wing: number }
  > = {
    rookie: { c1: '#38BDF8', c2: '#E0F2FE', wing: 0 },
    rising: { c1: '#10B981', c2: '#C9FF2E', wing: 1 },
    ace: { c1: '#2563EB', c2: '#7DD3FC', wing: 2 },
    master: { c1: '#9333EA', c2: '#F472B6', wing: 3 },
    legend: { c1: '#FF7A1A', c2: '#FFE14D', wing: 4 },
  };
  const p = palette[tier];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <polygon
        points="20,3 34,10 31,28 20,37 9,28 6,10"
        fill={p.c1}
        stroke="#10203A"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <polygon
        points="20,7.5 29.5,12.5 27.5,25.5 20,31.5 12.5,25.5 10.5,12.5"
        fill={p.c2}
        fillOpacity="0.45"
      />
      {p.wing >= 2 && (
        <path
          d="M2 13L8 15L7 21L2 17V13ZM38 13L32 15L33 21L38 17V13Z"
          fill={p.c2}
          stroke="#10203A"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      )}
      {p.wing >= 4 && (
        <polygon
          points="20,1 23.5,6.5 16.5,6.5"
          fill="#FFE14D"
          stroke="#10203A"
          strokeWidth="1.5"
        />
      )}
      <path
        d="M21 11L15 20.5H19.6L18.8 28L25 18.5H20.4L21 11Z"
        fill="#FFFFFF"
        stroke="#10203A"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
};

/** 四维运动战力潮玩收藏卡雷达图 SVG */
export const RadarChartSvg: React.FC<{
  speedPct: number;
  powerPct: number;
  spinPct: number;
  reachPct: number;
  primaryHex: string;
  accentHex: string;
  size?: number;
}> = ({
  speedPct,
  powerPct,
  spinPct,
  reachPct,
  primaryHex,
  accentHex,
  size = 136,
}) => {
  const cx = 70;
  const cy = 70;
  const maxR = 45;

  const pt = (angleDeg: number, pct: number): [number, number] => {
    const r = (Math.max(20, Math.min(100, pct)) / 100) * maxR;
    const rad = (angleDeg * Math.PI) / 180;
    return [cx + Math.cos(rad) * r, cy + Math.sin(rad) * r];
  };

  // 上: 移速(-90°), 右: 力量(0°), 下: 防守(90°), 左: 旋转(180°)
  const pTop = pt(-90, speedPct);
  const pRight = pt(0, powerPct);
  const pBottom = pt(90, reachPct);
  const pLeft = pt(180, spinPct);
  const polyPoints = [pTop, pRight, pBottom, pLeft]
    .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 140 140"
      className="radar-chart-svg"
      aria-label="四维运动能力雷达图"
    >
      <circle
        cx={cx}
        cy={cy}
        r={maxR + 5}
        fill="#F0F6FF"
        stroke="#10203A"
        strokeWidth="2"
      />
      {[0.35, 0.68, 1].map((scale, i) => {
        const r = maxR * scale;
        return (
          <polygon
            key={i}
            points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`}
            fill={i === 2 ? 'rgba(37, 99, 235, 0.05)' : 'none'}
            stroke={i === 2 ? '#93C5FD' : '#CBD5E1'}
            strokeWidth={i === 2 ? '1.6' : '1.1'}
          />
        );
      })}
      <line
        x1={cx}
        y1={cy - maxR}
        x2={cx}
        y2={cy + maxR}
        stroke="#CBD5E1"
        strokeWidth="1"
        strokeDasharray="3 2"
      />
      <line
        x1={cx - maxR}
        y1={cy}
        x2={cx + maxR}
        y2={cy}
        stroke="#CBD5E1"
        strokeWidth="1"
        strokeDasharray="3 2"
      />
      <polygon
        points={polyPoints}
        fill={primaryHex}
        fillOpacity="0.35"
        stroke={primaryHex}
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      {[pTop, pRight, pBottom, pLeft].map(([x, y], idx) => (
        <circle
          key={idx}
          cx={x}
          cy={y}
          r="3.8"
          fill={accentHex || '#C9FF2E'}
          stroke="#10203A"
          strokeWidth="1.8"
        />
      ))}
      <text x={cx} y={13} textAnchor="middle" className="radar-axis-label">
        移速
      </text>
      <text x={129} y={cy + 4} textAnchor="middle" className="radar-axis-label">
        力量
      </text>
      <text x={cx} y={135} textAnchor="middle" className="radar-axis-label">
        防守
      </text>
      <text x={11} y={cy + 4} textAnchor="middle" className="radar-axis-label">
        旋转
      </text>
    </svg>
  );
};
