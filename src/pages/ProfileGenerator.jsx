import { useCallback } from 'react';
import ImageEditor from '../components/ImageEditor';
import { PageHeader } from '../components/Ui';
import { useSettings } from '../utils/useSettings';

export default function ProfileGenerator() {
  const s = useSettings();
  const getOutputs = useCallback((frame) => {
    const h1080 = Math.round((1080 * frame.height) / frame.width);
    const list = [{ id: '1080', label: 'Facebook profile (default)', w: 1080, h: h1080 }];
    if (frame.width !== 1080) list.push({ id: 'original', label: 'Original frame resolution', w: frame.width, h: frame.height, suffix: '_Original' });
    return list;
  }, []);
  return (
    <>
      <PageHeader eyebrow="Module 01" title="Facebook Profile Picture">
        Upload your photo, position it behind the approved Furoclav frame, and download a 1080 × 1080 Facebook profile picture (or the original 1254 × 1254 frame).
      </PageHeader>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8">
        {s.source === 'loading' ? null : (
          <ImageEditor kind="profile" frameUrl={s.assets.profileFrame} filenameBase="Furoclav_Profile_Picture_2026"
                       analyticsEvent="profile_generated" getOutputs={getOutputs} defaultOutput="1080" />
        )}
      </div>
    </>
  );
}
