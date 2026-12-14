// Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
import Image from 'next/image';
import appIcon from '../../playground/public/candledock-icon.png';

export function LogoMark({ size = 28 }: { size?: number }) {
  return <Image src={appIcon} width={size} height={size} alt="" />;
}

export function Logo() {
  return (
    <span className="logo">
      <LogoMark />
      <span className="logo-word">CandleDock</span>
    </span>
  );
}
