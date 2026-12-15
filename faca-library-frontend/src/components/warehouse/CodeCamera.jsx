import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Button } from 'antd';

export default function CodeCamera({ onCode }) {
    const video = useRef(null);
    const [enabled, setEnabled] = useState(false);
    const [error, setError] = useState('');
    const accept = useEffectEvent(onCode);
    useEffect(() => {
        if (!enabled) return;
        let stopped = false;
        let stream;
        let timer;
        function release() {
            stopped = true;
            window.clearTimeout(timer);
            stream?.getTracks().forEach(track => track.stop());
        }
        async function scan() {
            try {
                const detector = new window.BarcodeDetector();
                stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
                if (stopped) return release();
                video.current.srcObject = stream;
                await video.current.play();
                while (!stopped) {
                    const codes = await detector.detect(video.current);
                    if (stopped) return;
                    const code = codes[0]?.rawValue?.trim();
                    if (code) {
                        release();
                        setEnabled(false);
                        if (code.length <= 160) accept(code);
                        else setError('Mã vượt quá 160 ký tự.');
                        return;
                    }
                    await new Promise(resolve => { timer = window.setTimeout(resolve, 250); });
                }
            } catch {
                if (stopped) return;
                release();
                setEnabled(false);
                setError('Không đọc được camera. Hãy nhập mã hoặc dùng máy quét.');
            }
        }
        scan();
        return release;
    }, [enabled]);
    if (!window.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) return null;
    return <>
        <Button className="mt-2" onClick={() => { setError(''); setEnabled(!enabled); }}>
            {enabled ? 'Tắt camera' : 'Quét QR / Barcode bằng camera'}
        </Button>
        {enabled && <video ref={video} muted playsInline className="mt-2 max-h-56 w-full rounded-lg bg-black" />}
        {error && <p role="alert">{error}</p>}
    </>;
}
