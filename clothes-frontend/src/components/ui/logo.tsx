import { Link } from '@tanstack/react-router';
import logo from '@/assets/clothes.jpg';

export function Logo() {
  return (
    <Link to="/control-panel" className="block">
      <img src={logo} alt="Clothes Saldos Americanos" width={125} height={70} className="h-auto w-20 sm:w-28 md:w-31" />
    </Link>
  );
}
