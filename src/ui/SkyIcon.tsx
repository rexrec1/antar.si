import { Cloud, CloudFog, CloudHail, CloudLightning, CloudMoon, CloudRain, CloudRainWind, CloudSnow, CloudSun, type LucideIcon, type LucideProps, Moon, Snowflake, Sun, Wind, Zap } from 'lucide-react'
import { createElement } from 'react'
import type { Sky } from '@/ha/weather'

const ICON: Record<Sky, LucideIcon> = {
  clear: Sun,
  partly: CloudSun,
  cloudy: Cloud,
  rain: CloudRain,
  pour: CloudRainWind,
  thunder: Zap,
  storm: CloudLightning,
  snow: Snowflake,
  sleet: CloudSnow,
  hail: CloudHail,
  fog: CloudFog,
  wind: Wind,
}

/** Icon of a weather (the moon instead of the sun at night) */
export const SkyIcon = ({ sky, night = false, ...props }: { sky: Sky; night?: boolean } & LucideProps) =>
  createElement(night && sky === 'clear' ? Moon : night && sky === 'partly' ? CloudMoon : ICON[sky], props)
