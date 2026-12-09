import byd from '../../assets/stock-logos/byd.png';
import catl from '../../assets/stock-logos/catl.png';
import cmb from '../../assets/stock-logos/cmb.png';
import eastMoney from '../../assets/stock-logos/east-money.png';
import midea from '../../assets/stock-logos/midea.png';
import moutai from '../../assets/stock-logos/moutai.png';
import pingAn from '../../assets/stock-logos/ping-an.png';
import styles from './CompanyLogoStrip.module.css';

const companies = [
  { name: '贵州茅台', code: '600519', logo: moutai },
  { name: '比亚迪', code: '002594', logo: byd },
  { name: '宁德时代', code: '300750', logo: catl },
  { name: '招商银行', code: '600036', logo: cmb },
  { name: '中国平安', code: '601318', logo: pingAn },
  { name: '美的集团', code: '000333', logo: midea },
  { name: '东方财富', code: '300059', logo: eastMoney },
];

export function CompanyLogoStrip() {
  const items = companies.map(({ name, code, logo }) => (
    <li className={styles.company} key={code}>
      <img className={styles.logo} src={logo} alt="" width="56" height="38" decoding="async" />
      <span className={styles.companyText}>{name}<span className={styles.code}>{code}</span></span>
    </li>
  ));

  return (
    <section className={styles.strip} aria-label="A 股公司标志">
      <div className={styles.viewport}>
        <div className={styles.track}>
          <ul className={styles.list} role="list">{items}</ul>
          <ul className={styles.list} aria-hidden="true">{items}</ul>
        </div>
      </div>
    </section>
  );
}
