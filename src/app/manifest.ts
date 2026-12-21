import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'P.S.R.D. Report Generator',
    short_name: 'P.S.R.D.',
    description:
      'Field service report generator with ClickUp integration for AV & service technicians.',
    start_url: '/',
    display: 'standalone',
    background_color: '#f5f6f8',
    theme_color: '#ffffff',
  };
}
