import React from 'react';
import { useI18n } from '../i18n/useI18n';

interface HandGuideProps {
  activeFinger?: number | null;
  accentColor?: string;
}

/**
 * Minimal, clean geometric right-hand finger guide (1 = thumb to 5 = pinky).
 */
export const HandGuide: React.FC<HandGuideProps> = ({
  activeFinger = null,
  accentColor = '#3D7A57',
}) => {
  const { t } = useI18n();
  const fingers = [
    { num: 1, label: t('fingerThumb'), height: 'h-6' },
    { num: 2, label: t('fingerIndex'), height: 'h-8' },
    { num: 3, label: t('fingerMiddle'), height: 'h-9' },
    { num: 4, label: t('fingerRing'), height: 'h-8' },
    { num: 5, label: t('fingerPinky'), height: 'h-6' },
  ];

  return (
    <div className="inline-flex items-end gap-1.5" aria-label="Right hand fingers 1 to 5">
      {fingers.map((f) => {
        const isActive = activeFinger === f.num;
        return (
          <div key={f.num} className="flex flex-col items-center gap-1" title={f.label}>
            <div
              className={`flex w-6 items-center justify-center rounded-t-full rounded-b-md border text-xs font-bold transition-all ${f.height}`}
              style={
                isActive
                  ? {
                      backgroundColor: accentColor,
                      borderColor: accentColor,
                      color: '#FFFFFF',
                    }
                  : {
                      backgroundColor: '#FAF8F4',
                      borderColor: '#D8D1C4',
                      color: '#6C675E',
                    }
              }
            >
              {f.num}
            </div>
          </div>
        );
      })}
    </div>
  );
};
