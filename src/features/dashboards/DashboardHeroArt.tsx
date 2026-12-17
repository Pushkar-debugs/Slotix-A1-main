import heroArt from '../../assets/slotix-hero.jpg';

/**
 * Full-bleed isometric smart parking + ANPR CCTV backdrop for the staff
 * dashboard hero cards. Renders as absolute background layers; the parent
 * card must be `relative overflow-hidden`. Not used on the user dashboard.
 */
export function DashboardHeroArt() {
  return (
    <>
      <img
        src={heroArt}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        style={{ objectPosition: 'right center' }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg, rgba(15, 17, 23, 0.96) 0%, rgba(15, 17, 23, 0.85) 45%, rgba(15, 17, 23, 0.30) 78%, rgba(15, 17, 23, 0.15) 100%)',
        }}
      />
    </>
  );
}
