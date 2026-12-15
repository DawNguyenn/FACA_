import { Link } from 'react-router-dom';
import { ShieldCheck, Code, HelpCircle } from 'lucide-react';
import lgLogo from '../../assets/images/lg.png';
import { useSmartTranslate } from '../../hooks/useSmartTranslate';
import '../../styles/Footer.css';

const Footer = () => {
    const { smartT } = useSmartTranslate();

    return (
        <footer className="main-footer">
            <div className="footer-container">
                <div className="footer-left">
                    <div className="footer-brand">
                        <img
                            src={lgLogo}
                            alt="FACTS Logo"
                            className="h-5 w-5 shrink-0 object-contain"
                        />
                        <span>FACA Library & Inventory Management System</span>
                    </div>
                    <div className="footer-subtext">
                        <span className="footer-dept">{smartT('Quản lý FACA & Kho Vật tư')}</span>
                        <span className="separator">•</span>
                        <span className="footer-author">
                            <Code size={12} className="author-code-icon" />
                            Crafted by <strong className="author-name">Dawn</strong>
                        </span>
                        <span className="separator">•</span>
                        <Link
                            to="/help"
                            className="inline-flex items-center gap-1 text-slate-500 transition-colors hover:text-[#C8102E] no-underline"
                        >
                            <HelpCircle size={12} />
                            <span>{smartT('Hướng dẫn sử dụng')}</span>
                        </Link>
                    </div>
                </div>

                <div className="footer-right">
                    <div className="security-tag">
                        <ShieldCheck size={16} color="#28a745" />
                        <span>{smartT('Hệ thống Bảo mật Nội bộ LG Innotek', 'auth.internalSecurity')}</span>
                    </div>
                    <p className="copyright">{smartT('© 2026 LG Innotek Vietnam Hải Phòng. All Rights Reserved.')}</p>
                </div>
            </div>
        </footer>
    );
};

export default Footer;