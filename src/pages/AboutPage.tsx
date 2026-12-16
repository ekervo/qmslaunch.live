import { useCopy } from '@/i18n/useCopy'
import { CreatorsSection } from '@/components/about/CreatorsSection'
import { FaqSection } from '@/components/about/FaqSection'
import { FeaturesSection } from '@/components/about/FeaturesSection'
import { FeesSection } from '@/components/about/FeesSection'
import { FlowSection } from '@/components/about/FlowSection'
import { GraduationSection } from '@/components/about/GraduationSection'
import { Hero } from '@/components/about/Hero'
import { MarqueeStrip } from '@/components/about/MarqueeStrip'
import { QuantumSection } from '@/components/about/QuantumSection'
import { CourtyardSections } from '@/components/about/CourtyardSections'

export function AboutPage() {
  const copy = useCopy().about
  return (
    <div className="pb-24">
      <Hero />
      <FlowSection />
      <FeaturesSection />
      <QuantumSection />
      <FeesSection />
      <GraduationSection />
      <CreatorsSection />
      <CourtyardSections />
      <MarqueeStrip />
      <FaqSection />
      <p className="mx-auto max-w-3xl px-4 text-center text-xs text-pretty" style={{ color: 'var(--subtle)' }}>
        {copy.disclaimer}
      </p>
    </div>
  )
}
