# 커스텀 3D 모델 폴더 (`public/models/`)

이 폴더에 `.glb` 파일을 넣어두고 페이지를 새로고침하면, 기존 절차적 3D 도형이 **자동으로 실제 3D 모델로 교체**됩니다. (크기와 바닥 높이 `y=0`은 자동 정규화됩니다.)

| 파일명 | 적용 위치 | 권장 높이(m) | 추천 오픈 출처 |
| --- | --- | --- | --- |
| `pagoda.glb` | 대웅전 앞마당 삼층석탑 | 4.8m | [국가유산 디지털 서비스 — 경주 고선사지 삼층석탑](https://digital.khs.go.kr/record/recordDetail3D.do?ichDataUid=13921661843230600369&bizId=20210000011) (공공누리 제1유형) |
| `bell.glb` | 범종각 범종 | 1.9m | 국가유산 디지털 서비스 범종 3D 데이터 |
| `iljumun.glb` | 일주문 | 6.8m | 국가유산 디지털 서비스 / Sketchfab CC0 |
| `daeungjeon.glb` | 대웅전 법당 | 9.5m | 국가유산 디지털 서비스 / Sketchfab CC0 |
| `incense.glb` | 앞마당 청동 향로 | 1.3m | 국가유산 디지털 서비스 / Sketchfab CC0 |
| `lantern.glb` | 석등 (전체 6개 일괄 교체) | 2.1m | 국가유산 디지털 서비스 석등 3D 데이터 |
| `teahouse.glb` | 후원 다실 | 5.8m | Sketchfab CC0 / 직접 제작 |
| `study.glb` | 정진당 | 5.8m | Sketchfab CC0 / 직접 제작 |

> **팁**: 국가유산 디지털 서비스에서 `.obj`/`.fbx`로 다운로드한 경우, Blender에서 열어 **파일 → 내보내기 → glTF 2.0 (`.glb`)**으로 변환하면 웹에서 바로 가볍게 로드됩니다.
