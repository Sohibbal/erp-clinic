import { TopNavBar } from '../components/layout/TopNavBar';
import { Footer } from '../components/layout/Footer';
import { Hero } from '../features/landing/components/Hero';
import { Pricing } from '../features/landing/components/Pricing';
import { Promo } from '../features/landing/components/Promo';
import { SocialMedia } from '../features/landing/components/SocialMedia';
import { PublicBeautyWidget } from '../features/copilot/components/PublicBeautyWidget';

export default function Home() {
  return (
    <>
      <TopNavBar />
      <main className="flex-grow">
        <Hero />
        <Pricing />
        <Promo />
        <SocialMedia />
      </main>
      <Footer />
      <PublicBeautyWidget />
    </>
  );
}
