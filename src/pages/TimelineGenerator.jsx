import { useCallback } from 'react';
import ImageEditor from '../components/ImageEditor';
import { PageHeader } from '../components/Ui';
import { useSettings } from '../utils/useSettings';

export default function TimelineGenerator() {
  const s = useSettings();
  const getOutputs = useCallback((frame) => {
    const ratio = frame.width / frame.height;
    const near3 = Math.abs(ratio - 3) / 3 < 0.03;
    const list = [{ id: 'original', label: 'Original resolution', w: frame.width, h: frame.height }];
    if (near3) {
      // Exact 3:1 canvas; artwork scaled proportionally (never stretched), tiny remainder padded.
      const W = 3000, H = 1000;
      const k = Math.min(W / frame.width, H / frame.height);
      const cw = frame.width * k, ch = frame.height * k;
      list.push({ id: 'hires', label: 'High resolution 3:1', w: W, h: H, suffix: '_3x1', content: { x: (W - cw) / 2, y: (H - ch) / 2, w: cw, h: ch } });
    } else {
      const W = 3000, H = Math.round((3000 * frame.height) / frame.width);
      list.push({ id: 'hires', label: 'High resolution (same aspect)', w: W, h: H, suffix: '_HiRes' });
    }
    // Facebook cover-compatible (desktop 851×315 at 2×): artwork scaled to fit, safe padding added.
    const FW = 1702, FH = 630, pad = 0.03;
    const k = Math.min((FW * (1 - 2 * pad)) / frame.width, (FH * (1 - 2 * pad)) / frame.height);
    const cw = frame.width * k, ch = frame.height * k;
    list.push({ id: 'facebook', label: 'Facebook cover (safe padding)', w: FW, h: FH, suffix: '_Facebook', content: { x: (FW - cw) / 2, y: (FH - ch) / 2, w: cw, h: ch } });
    return list;
  }, []);
  return (
    <>
      <PageHeader eyebrow="Module 02" title="Facebook Timeline Photo">
        Your photo appears only in the transparent area on the right of the approved artwork. The artwork itself is never changed or stretched.
      </PageHeader>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8">
        {s.source === 'loading' ? null : (
          <ImageEditor kind="timeline" frameUrl={s.assets.timelineFrame} filenameBase="Furoclav_Timeline_Photo_2026"
                       analyticsEvent="timeline_generated" getOutputs={getOutputs} defaultOutput="original" />
        )}
      </div>
    </>
  );
}
