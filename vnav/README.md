# VNav – Bản đồ & Dẫn đường Việt Nam (app cho iPhone)

VNav là ứng dụng bản đồ chạy trên Safari và **cài được lên màn hình chính iPhone như một app** (PWA).
Bạn thao tác giống Google Maps: chụm hai ngón tay để phóng to/thu nhỏ, xoay bằng hai ngón, vuốt hai ngón lên/xuống để nghiêng xem 3D, chạm giữ để ghim một điểm.

## Tính năng

| Nhóm | Chức năng |
|---|---|
| Bản đồ | Bản đồ vector chi tiết toàn Việt Nam (OpenStreetMap), tên địa danh tiếng Việt, **4 kiểu: Mặc định / Vệ tinh / Địa hình / Ban đêm** |
| 2D / 3D | Nút 2D↔3D, **toà nhà 3D**, **địa hình 3D** (núi nổi khối theo độ cao thật), đổ bóng địa hình, la bàn, chế độ xoay theo hướng điện thoại |
| Chủ quyền | Luôn hiển thị **Quần đảo Hoàng Sa (Việt Nam)**, **Quần đảo Trường Sa (Việt Nam)**, **Biển Đông** |
| Tìm kiếm | Tìm địa điểm/địa chỉ/toạ độ, gợi ý khi gõ, tìm bằng giọng nói, lịch sử, địa điểm đã lưu, Nhà/Công ty |
| Chi tiết địa điểm | Địa chỉ đầy đủ kiểu Việt Nam (số nhà, đường, phường/xã, quận/huyện, tỉnh/thành, mã bưu chính), **giờ mở cửa + trạng thái Đang mở/Đã đóng**, điện thoại (bấm để gọi), website, email, Facebook, tiện ích (Wi‑Fi, xe lăn, thanh toán, loại xăng, đầu sạc…), **ảnh và mô tả từ Wikipedia**, **Plus Code** (dùng được trên Google Maps), toạ độ, độ cao |
| Quanh đây | Cây xăng, trạm sạc, nhà hàng, cà phê, ATM, bãi đỗ xe, khách sạn, bệnh viện, nhà thuốc, sửa xe, công an… |
| Chỉ đường | Ô tô, **xe máy (tự tránh cao tốc)**, xe đạp, đi bộ; nhiều phương án tuyến; thêm điểm dừng; tránh trạm thu phí/cao tốc/phà; danh sách từng bước bằng tiếng Việt |
| Dẫn đường | Dẫn đường từng chặng **bằng giọng nói tiếng Việt**, mũi tên rẽ, gợi ý làn đường, giờ đến, quãng đường còn lại, **tự tính lại tuyến khi đi sai**, giữ màn hình sáng, chế độ **mô phỏng** để xem trước |
| Cảnh báo | **Camera tốc độ**, đường sắt cắt ngang, trạm thu phí, gờ giảm tốc, khu trường học, đường cong nguy hiểm – đọc cảnh báo trước khi đến |
| Tốc độ | Đồng hồ tốc độ, **biển giới hạn tốc độ của đoạn đường đang đi**, cảnh báo (âm thanh + giọng nói) khi vượt quá |
| Lái xe tự do | Không cần đặt lộ trình: vẫn hiện tốc độ, giới hạn tốc độ, tên đường và cảnh báo camera phía trước |
| Lớp biển báo | Hiển thị biển STOP, nhường đường, đèn tín hiệu, camera, biển tốc độ tối đa trên bản đồ |
| Khác | Đo khoảng cách, chia sẻ vị trí, độ cao so với mực nước biển, thời tiết hiện tại, lưu đệm bản đồ đã xem để dùng khi sóng yếu |

## Cài lên iPhone

1. Đưa thư mục `vnav/` lên một máy chủ **HTTPS** (xem bên dưới – GitHub Pages miễn phí là đủ).
2. Mở địa chỉ bằng **Safari** trên iPhone.
3. Bấm nút **Chia sẻ** ⬆︎ → **Thêm vào MH chính**.
4. Mở **VNav** từ màn hình chính, cho phép **Vị trí** (nên bật “Vị trí chính xác”).

> Định vị GPS, giọng nói và la bàn chỉ hoạt động qua HTTPS.

### Đăng miễn phí bằng GitHub Pages

1. Gộp (merge) nhánh này vào `main`.
2. Vào **Settings → Pages** của kho → *Source*: **Deploy from a branch** → chọn `main`, thư mục `/ (root)` → **Save**.
3. Sau ~1 phút, app nằm tại `https://mazier1208.github.io/htmll/vnav/`.

### Chạy thử trên máy tính

```bash
cd vnav
python3 -m http.server 8080
# mở http://localhost:8080
```

## Nguồn dữ liệu (mở, miễn phí, không cần API key)

- Bản đồ: © OpenStreetMap contributors, [OpenFreeMap](https://openfreemap.org)
- Vệ tinh: Esri World Imagery · Địa hình: OpenTopoMap, AWS Terrain Tiles
- Chỉ đường: OSRM ([routing.openstreetmap.de](https://routing.openstreetmap.de) – FOSSGIS)
- Tìm kiếm: Photon, Nominatim · Biển báo/camera/giới hạn tốc độ: OpenStreetMap qua Overpass API
- Thời tiết, độ cao: Open-Meteo · Thư viện bản đồ: MapLibre GL JS 5 (đi kèm trong `vendor/`)

Các dịch vụ miễn phí này có giới hạn lượt dùng hợp lý – phù hợp dùng cá nhân. Nếu phát hành rộng, nên tự chạy máy chủ OSRM/Nominatim hoặc dùng dịch vụ trả phí.

### Địa chỉ chi tiết hơn với Vietmap hoặc Goong

Dữ liệu OpenStreetMap ở Việt Nam còn thiếu số nhà ở nhiều nơi. Để có địa chỉ chi tiết đến số nhà, ngõ/hẻm như các app thương mại:
**Menu → Cài đặt → Nguồn địa chỉ & tìm kiếm** → chọn **Vietmap** hoặc **Goong** → dán API key của bạn (đăng ký tài khoản nhà phát triển trên trang của họ).
Tìm kiếm, ghim vị trí và địa chỉ của địa điểm sẽ dùng nguồn đó; nếu lỗi, app tự quay về OpenStreetMap.

> Không dùng được dữ liệu Google Maps: điều khoản của Google cấm lấy dữ liệu địa điểm của họ để hiển thị trên bản đồ không phải của Google.

### Dùng bản đồ Vietmap / Goong / MapTiler

Vào **Menu → Cài đặt → Style URL tùy chỉnh**, dán URL style (MapLibre/Mapbox GL) kèm API key của bạn, ví dụ style do Vietmap cấp sau khi đăng ký tài khoản nhà phát triển. Bản đồ mặc định sẽ được thay bằng style đó.

## Giới hạn hiện tại (nói thẳng)

- **Không có dữ liệu tắc đường thời gian thực** – thời gian là ước tính theo dữ liệu đường.
- Camera, biển báo, giới hạn tốc độ lấy từ OpenStreetMap (cộng đồng đóng góp) nên **có thể thiếu** ở một số tuyến. Bạn có thể bổ sung trên openstreetmap.org.
- Là web app nên khi tắt màn hình/chuyển sang app khác, iOS có thể tạm dừng GPS và giọng nói. Muốn chạy nền như app gốc cần đóng gói bằng Capacitor + Xcode (cần máy Mac và tài khoản Apple Developer).
- Luôn quan sát và tuân thủ biển báo thực tế, hiệu lệnh của CSGT.

## Cấu trúc mã

```
vnav/
├── index.html            giao diện
├── css/app.css           kiểu dáng (giống Google Maps, hỗ trợ tai thỏ / Dynamic Island)
├── js/app.js             điều khiển giao diện
├── js/mapcore.js         bản đồ, kiểu bản đồ, 3D, địa hình, lớp phủ
├── js/routing.js         chỉ đường + hướng dẫn tiếng Việt
├── js/navigation.js      dẫn đường GPS, giọng nói, cảnh báo, tính lại tuyến
├── js/drive.js           chế độ lái xe tự do
├── js/overpass.js        biển báo, camera, giới hạn tốc độ (OSM)
├── js/search.js          tìm kiếm, địa chỉ, quanh đây
├── js/icons.js           vẽ biển báo kiểu QCVN 41, mũi tên rẽ
├── js/store.js           cài đặt, địa điểm đã lưu
├── js/config.js          địa chỉ các nguồn dữ liệu
├── sw.js                 chạy ngoại tuyến, lưu đệm bản đồ
└── manifest.webmanifest  thông tin cài đặt app
```
