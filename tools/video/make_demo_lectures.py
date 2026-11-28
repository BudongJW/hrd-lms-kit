"""
Builds the demo lecture videos in public/assets/media (synthetic slide lectures, no audio).

    pip install pillow imageio-ffmpeg
    python tools/video/make_demo_lectures.py

Each slide is shown for a fixed time with a running clock, encoded as H.264 MP4 at 1 frame per
second with a keyframe every 5 seconds so seeking works in every browser.
"""
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont
import imageio_ffmpeg

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'assets', 'media')
W, H = 960, 540
FONT_DIRS = [r'C:\Windows\Fonts', '/usr/share/fonts/truetype/nanum', '/Library/Fonts']
FONT_FILES = [('malgunbd.ttf', 'malgun.ttf'), ('NanumGothicBold.ttf', 'NanumGothic.ttf'), ('AppleSDGothicNeo.ttc', 'AppleSDGothicNeo.ttc')]


def font_pair():
    for d in FONT_DIRS:
        for bold, regular in FONT_FILES:
            b, r = os.path.join(d, bold), os.path.join(d, regular)
            if os.path.exists(b) and os.path.exists(r):
                return b, r
    sys.exit('Korean font not found (Malgun Gothic or Nanum Gothic)')


BOLD, REGULAR = font_pair()
F = {
    'h1': ImageFont.truetype(BOLD, 44),
    'h2': ImageFont.truetype(BOLD, 34),
    'body': ImageFont.truetype(REGULAR, 26),
    'small': ImageFont.truetype(REGULAR, 18),
    'tag': ImageFont.truetype(BOLD, 18),
}
PRIMARY = (31, 79, 191)
INK = (28, 35, 48)
GRAY = (71, 85, 105)
LINE = (226, 229, 234)

LECTURES = [
    {
        'file': 'lecture-http.mp4',
        'course': '클라우드 기반 백엔드 개발자 양성과정',
        'title': 'HTTP와 REST API 기초',
        'slides': [
            ('학습 목표', ['HTTP 요청과 응답 구조 이해', 'REST API 설계 원칙 파악', '상태 코드별 처리 기준 정리']),
            ('HTTP 요청과 응답', ['요청: 메서드, 경로, 헤더, 본문', '응답: 상태 코드, 헤더, 본문', '무상태(stateless) 통신 원칙']),
            ('주요 메서드', ['GET: 자원 조회', 'POST: 자원 생성', 'PUT, PATCH: 자원 수정', 'DELETE: 자원 삭제']),
            ('상태 코드', ['2xx: 정상 처리', '4xx: 요청 오류 (400, 401, 403, 404)', '5xx: 서버 오류']),
        ],
        'seconds': 30,
    },
    {
        'file': 'lecture-sql.mp4',
        'course': '클라우드 기반 백엔드 개발자 양성과정',
        'title': '데이터베이스 설계와 SQL',
        'slides': [
            ('학습 목표', ['관계형 데이터 모델 이해', '정규화 기준 적용', '기본 SQL 작성']),
            ('테이블 설계', ['기본키와 외래키 지정', '1, 2, 3 정규형 적용', '조회 빈도에 따른 색인 설계']),
            ('기본 SQL', ['SELECT, WHERE, ORDER BY', 'JOIN으로 여러 테이블 결합', 'GROUP BY와 집계 함수']),
            ('트랜잭션', ['원자성, 일관성, 고립성, 지속성', 'COMMIT과 ROLLBACK', '동시성 제어와 잠금']),
            ('실습 안내', ['훈련생 명부 테이블 작성', '출결 집계 SQL 작성', '결과 화면 캡처 후 제출']),
        ],
        'seconds': 30,
    },
    {
        'file': 'lecture-deploy.mp4',
        'course': '클라우드 기반 백엔드 개발자 양성과정',
        'title': '클라우드 배포 실습 안내',
        'slides': [
            ('실습 개요', ['컨테이너 이미지 작성', '클라우드 서버 배포', '도메인 연결과 HTTPS 적용']),
            ('컨테이너 이미지', ['Dockerfile 작성 기준', '이미지 크기 최소화', '비밀 값은 환경 변수로 분리']),
            ('배포와 점검', ['상태 확인 경로 구성', '로그 확인 방법', '장애 시 이전 버전 복구']),
            ('제출 안내', ['배포 주소와 저장소 주소 제출', '제출 기한: 훈련일 종료 시까지', '평가 기준: 정상 동작, 문서화']),
        ],
        'seconds': 30,
    },
]


def frame(lec, idx, slide, t, total):
    img = Image.new('RGB', (W, H), 'white')
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 64], fill=(246, 247, 249))
    d.line([0, 64, W, 64], fill=LINE, width=1)
    d.rectangle([40, 20, 64, 44], fill=PRIMARY)
    d.text((76, 18), lec['course'], font=F['small'], fill=GRAY)
    d.text((W - 40, 18), f'{idx + 1} / {len(lec["slides"])}', font=F['small'], fill=GRAY, anchor='ra')
    if idx == 0:
        d.text((60, 110), lec['title'], font=F['h1'], fill=INK)
        d.line([60, 180, 220, 180], fill=PRIMARY, width=4)
        y = 220
    else:
        y = 110
    title, bullets = slide
    d.text((60, y), title, font=F['h2'], fill=PRIMARY if idx else INK)
    y += 70
    for b in bullets:
        d.rectangle([64, y + 13, 72, y + 21], fill=PRIMARY)
        d.text((92, y), b, font=F['body'], fill=INK)
        y += 50
    # running clock and progress line
    d.line([0, H - 6, W, H - 6], fill=LINE, width=6)
    d.line([0, H - 6, int(W * t / total), H - 6], fill=PRIMARY, width=6)
    clock = f'{t // 60:02d}:{t % 60:02d} / {total // 60:02d}:{total % 60:02d}'
    d.text((W - 40, H - 44), clock, font=F['tag'], fill=GRAY, anchor='ra')
    d.text((40, H - 44), '데모용 가상 강의', font=F['tag'], fill=GRAY)
    return img


def build(lec):
    total = lec['seconds'] * len(lec['slides'])
    out = os.path.join(OUT, lec['file'])
    cmd = [
        imageio_ffmpeg.get_ffmpeg_exe(), '-y', '-loglevel', 'error',
        '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', '1', '-i', '-',
        '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '30', '-tune', 'stillimage',
        '-g', '5', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out,
    ]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for t in range(total):
        idx = min(t // lec['seconds'], len(lec['slides']) - 1)
        p.stdin.write(frame(lec, idx, lec['slides'][idx], t, total).tobytes())
    p.stdin.close()
    p.wait()
    print(f'{lec["file"]}: {total} s, {os.path.getsize(out) // 1024} KB')


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for lec in LECTURES:
        build(lec)
