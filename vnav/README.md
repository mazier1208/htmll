# VNav – Bản đồ & Dẫn đường Việt Nam (app cho iPhone)

VNav là ứng dụng bản đồ chạy trên Safari và **cài được lên màn hình chính iPhone như một app** (PWA).
Bạn thao tác giống Google Maps: chụm hai ngón tay để phóng to/thu nhỏ, xoay bằng hai ngón, vuốt hai ngón lên/xuống để nghiêng xem 3D, chạm giữ để ghim một điểm.

## Tính năng

| Nhóm | Chức năng |
|---|---|
| Bản đồ | Bản đồ vector chi tiết toàn Việt Nam (OpenStreetMap), tên địa danh tiếng Việt, **4 kiểu: Mặc định / Vệ tinh / Địa hình / Ban đêm** |
| 2D / 3D | Nút 2D↔3D, **toà nhà 3D có mặt tiền, cửa sổ và mái** (nhà phố, chung cư, cao ốc kính; ánh đèn ban đêm), **địa hình 3D** (núi nổi khối theo độ cao thật), đổ bóng địa hình, la bàn, chế độ xoay theo hướng điện thoại |
| Vệ tinh gọn (hybrid) | Ảnh vệ tinh là chính: chỉ vẽ nét mảnh cho đường chính (vàng) và đường phố (trắng mờ), ngõ nhỏ hiện dần khi phóng to; ẩn đường mòn, viền đường, mũi tên một chiều và địa điểm nhỏ để không rối mắt |
| Dễ đọc | Nhãn bản đồ chữ đứng (không nghiêng) cho dễ đọc dấu tiếng Việt, cỡ chữ lớn hơn, viền chữ dày; biểu tượng danh mục và menu dạng nét thống nhất thay cho emoji; hộp nguồn dữ liệu thu gọn thành nút (i) |
| Chủ quyền | Luôn hiển thị **Quần đảo Hoàng Sa (Việt Nam)**, **Quần đảo Trường Sa (Việt Nam)**, **Biển Đông** |
| Tìm kiếm | Tìm địa điểm/địa chỉ/toạ độ, gợi ý khi gõ, tìm bằng giọng nói, lịch sử, địa điểm đã lưu, Nhà/Công ty |
| Chi tiết địa điểm | Địa chỉ đầy đủ kiểu Việt Nam (số nhà, đường, phường/xã, quận/huyện, tỉnh/thành, mã bưu chính), **giờ mở cửa + trạng thái Đang mở/Đã đóng**, điện thoại (bấm để gọi), website, email, Facebook, tiện ích (Wi‑Fi, xe lăn, thanh toán, loại xăng, đầu sạc…), **ảnh và mô tả từ Wikipedia**, **Plus Code** (dùng được trên Google Maps), toạ độ, độ cao |
| Quanh đây | Cây xăng, trạm sạc, nhà hàng, cà phê, ATM, bãi đỗ xe, khách sạn, bệnh viện, nhà thuốc, sửa xe, công an… |
| Chỉ đường | Ô tô, **xe máy (tự tránh cao tốc)**, xe đạp, đi bộ; **thuật toán tìm đường riêng chạy ngay trên điện thoại** (A*), chọn **Nhanh nhất / Ngắn nhất**; nhiều phương án tuyến; thêm điểm dừng; tránh trạm thu phí/cao tốc/phà; danh sách từng bước bằng tiếng Việt |
| Tắc đường | Tô màu tuyến **xanh / cam (đông) / đỏ (tắc)**, số đoạn tắc và thời gian chậm trên từng phương án; **đọc cảnh báo "phía trước … đang tắc"**; nút **Báo tắc**; **tự phát hiện tắc** khi xe đứng yên lâu và **đề xuất đường tránh** nhanh hơn |
| Dẫn đường | Dẫn đường từng chặng **bằng giọng nói tiếng Việt**, mũi tên rẽ, gợi ý làn đường, giờ đến, quãng đường còn lại, **tự tính lại tuyến khi đi sai**, giữ màn hình sáng, chế độ **mô phỏng** để xem trước |
| Cảnh báo | **Camera tốc độ**, đường sắt cắt ngang, trạm thu phí, gờ giảm tốc, khu trường học, đường cong nguy hiểm – đọc cảnh báo trước khi đến |
| Tốc độ | Đồng hồ tốc độ, **biển giới hạn tốc độ của đoạn đường đang đi**, cảnh báo (âm thanh + giọng nói) khi vượt quá |
| Lái xe tự do | Không cần đặt lộ trình: vẫn hiện tốc độ, giới hạn tốc độ, tên đường và cảnh báo camera phía trước |
| Lớp biển báo | Hiển thị biển STOP, nhường đường, đèn tín hiệu, camera, biển tốc độ tối đa trên bản đồ |
| Như app thật | Màn hình khởi động cho mọi đời iPhone, hướng dẫn lần đầu (xin quyền vị trí, cách cài), báo khi mất mạng, tự báo có bản cập nhật, phím tắt từ biểu tượng (Về nhà / Công ty / Lái xe – Android), **trang tự kiểm tra dịch vụ & thiết bị** |
| Khác | Đo khoảng cách, chia sẻ vị trí, độ cao so với mực nước biển, thời tiết hiện tại, lưu đệm bản đồ đã xem để dùng khi sóng yếu |

## Cài lên iPhone

1. Đưa thư mục `vnav/` lên một máy chủ **HTTPS** (xem bên dưới – GitHub Pages miễn phí là đủ).
2. Mở địa chỉ bằng **Safari** trên iPhone.
3. Bấm nút **Chia sẻ** ⬆︎ → **Thêm vào MH chính**.
4. Mở **VNav** từ màn hình chính, cho phép **Vị trí** (nên bật “Vị trí chính xác”).

> Định vị GPS, giọng nói và la bàn chỉ hoạt động qua HTTPS.

### Định vị không hoạt động trên iPhone?

Trong app: **Menu › Trợ giúp › Định vị không hoạt động?** (hoặc bấm nút định vị khi nó có dấu **!** đỏ). Các bước:

1. **Cài đặt › Quyền riêng tư & Bảo mật › Dịch vụ định vị**: bật.
2. Cùng màn hình đó › **Trang web Safari** → **Khi dùng ứng dụng** + bật **Vị trí chính xác**.
3. Trong Safari: **aA** trên thanh địa chỉ › **Cài đặt trang web › Vị trí → Cho phép**.
4. **Cài đặt › Safari › Vị trí**: không để **Từ chối**.
5. Đã thêm vào MH chính mà lỡ bấm "Không cho phép": xoá biểu tượng, mở lại bằng Safari, cho phép, rồi thêm lại.
6. Mở link trong Zalo/Facebook thì vị trí thường bị chặn → **Mở bằng Safari**.

Thanh trạng thái trên đầu menu cho biết định vị đang ở trạng thái nào (đã định vị / đang tìm / bị chặn).

**Safari có vị trí nhưng app ở màn hình chính thì không** (đã sửa ở 1.2.1):

- App ở màn hình chính có quyền vị trí **riêng**, không dùng chung với Safari.
- iOS có thể âm thầm từ chối khi app tự hỏi vị trí lúc vừa mở mà người dùng chưa chạm vào màn hình. Từ 1.2.1, nếu bị từ chối kiểu đó, VNav tự hỏi lại ở lần chạm đầu tiên. Nút định vị luôn hỏi lại, kể cả khi trước đó đã bị chặn.
- Khi quay lại app (ví dụ sau khi vào Cài đặt bật quyền), VNav tự xin vị trí lại.
- Từ 1.3.1, app ở màn hình chính **không tự xin vị trí lúc mở** nếu chưa có quyền. Nút 📍 nhấp nháy xanh và có lời nhắc; bấm nút đó thì iPhone mới hiện cửa sổ hỏi. Lý do: iOS có thể âm thầm từ chối lần xin tự động, rồi nhớ lần từ chối đó cho đến khi tải lại app. Khi đó lần bấm sau cũng không hiện cửa sổ hỏi.
- Không thấy cửa sổ hỏi: hộp trợ giúp sẽ nói rõ lý do. Hoặc iPhone đang chặn hẳn (cần mở lại quyền trong Cài đặt, hoặc xoá biểu tượng rồi thêm lại), hoặc iPhone đang nhớ lần từ chối trong lần mở này (bấm **Tải lại app** rồi bấm 📍 ngay).
- Nếu vẫn không được, mở hộp trợ giúp định vị › **Chi tiết kỹ thuật** › **Sao chép** rồi gửi nội dung đó cho người hỗ trợ. Nội dung gồm chế độ (Safari hay app), trạng thái quyền, mã lỗi và thời điểm từng lần hỏi.

### Đăng miễn phí bằng GitHub Pages

1. Vào **Settings → Pages** của kho → *Source*: **Deploy from a branch**.
2. Chọn nhánh `claude/bold-cray-a9qogu` (hoặc `main` sau khi gộp), thư mục `/ (root)` → **Save**.
3. Sau 1–2 phút, app nằm tại **`https://mazier1208.github.io/htmll/vnav/`** (địa chỉ `…/htmll/` cũng tự chuyển vào app).
4. Mở link bằng **Safari** trên iPhone → làm theo hướng dẫn lần đầu → Chia sẻ › **Thêm vào MH chính**.
5. Vào Menu ☰ › **Kiểm tra dịch vụ & thiết bị** để xem từng dịch vụ (bản đồ, tìm kiếm, dữ liệu đường, tự tìm đường A*, GPS, giọng đọc…) có hoạt động trên máy bạn không.

Khi có bản mới, app tự báo *"Đã có phiên bản VNav mới – Tải lại"*.

### Chạy thử trên máy tính

```bash
cd vnav
python3 -m http.server 8080
# mở http://localhost:8080
```

## Thuật toán tìm đường

Mã nguồn trong `js/router/`. Chạy trong Web Worker nên không làm giật giao diện.

1. **Tải mạng lưới đường thật** từ OpenStreetMap (Overpass) trong một "hành lang" quanh điểm đi – điểm đến. Ở gần điểm đi và điểm đến thì lấy cả ngõ/hẻm; ở đoạn giữa đường xa thì chỉ lấy đường lớn.
2. **Dựng đồ thị có hướng** theo luật của từng phương tiện (`profiles.js`):
   - **Ô tô**: đi theo đường một chiều; không vào ngõ hay đường cấm ô tô.
   - **Xe máy**: không đi cao tốc hay đường dành riêng cho ô tô; được đi ngược chiều ở nơi có biển cho phép xe máy (`oneway:motorcycle=no`).
   - **Đi bộ**: bỏ qua đường một chiều, đi được qua phố đi bộ, cầu thang và đường mòn.
   - Mỗi loại đường có tốc độ trung bình riêng; đoạn có biển hạn chế tốc độ thì dùng tốc độ tối đa trên biển.
3. **A\* trên đồ thị cạnh** (edge-based). Cách này cho phép:
   - Xử lý **biển cấm rẽ** (cấm rẽ trái, cấm quay đầu, chỉ được đi thẳng…).
   - Cộng thêm chi phí cho rẽ trái (VN đi bên phải nên rẽ trái phải chờ lâu hơn), quay đầu và **đèn tín hiệu**.
   - **Nhanh nhất**: tối thiểu thời gian, có tính tắc đường. **Ngắn nhất**: tối thiểu quãng đường.
   - **Tránh trạm thu phí / tránh phà / tránh cao tốc**: mỗi lần đi vào đường thu phí, qua trạm thu phí, lên phà hay vào cao tốc bị cộng chi phí rất lớn (tương đương 1 giờ, hoặc 60 km với chế độ Ngắn nhất). Nhờ vậy app luôn chọn đường khác nếu có. Nếu không có đường khác (ví dụ ra đảo chỉ có phà), app vẫn chỉ đường và ghi rõ *"Không tránh được phà"*.
   - **Phà**: lấy cả tuyến phà (`route=ferry`) trong OSM. Thời gian đi phà tính theo thẻ `duration` (nếu có), cộng ~10 phút chờ phà. Có lệnh *"Lên phà …"* và *"Rời phà, đi tiếp …"*.
   - Xe máy, xe đạp, đi bộ không phải trả phí BOT nên không bị tính là đi đường thu phí.
4. **Tuyến thay thế**: tăng chi phí các đoạn của tuyến đã tìm, rồi tìm lại. Chỉ giữ tuyến khác biệt đủ nhiều (trùng dưới 75 %) và không chậm quá 45 %.
5. **Hướng dẫn rẽ tiếng Việt**:
   - Rẽ trái/phải, chếch, rẽ gắt.
   - Vòng xuyến có số lối ra, nhập làn, lên/xuống đường dẫn cao tốc, ngã ba, cuối đường.
6. Khi quãng đường quá xa, hoặc không tải được dữ liệu đường, app tự chuyển sang máy chủ OSRM. Giới hạn là khoảng 60 km cho ô tô/xe máy và 15 km cho đi bộ, tính theo đường chim bay.

### Tắc đường lấy từ đâu

| Nguồn | Cần gì | Ghi chú |
|---|---|---|
| **Dự báo giờ cao điểm** | Không cần | Theo giờ VN (cao điểm sáng ~7:45, chiều ~17:35, nhẹ hơn cuối tuần). Áp dụng ở 10 đô thị lớn (Hà Nội, TP.HCM, Đà Nẵng, Hải Phòng, Cần Thơ…). Đường lớn bị ảnh hưởng nhiều hơn ngõ. Ô tô chịu ảnh hưởng nhiều hơn xe máy. |
| **Báo cáo tắc đường** | Không cần | Nguồn: nút **Báo tắc** khi dẫn đường, hoặc app tự phát hiện khi xe gần như đứng yên trên 90 giây ở đoạn lẽ ra chạy trên 20 km/h. Báo cáo lưu trên máy và hết hạn sau 45 phút. |
| **Trực tiếp – TomTom Traffic** | API key miễn phí | Nhập tại **Cài đặt → Giao thông trực tiếp (TomTom)**, bấm **Kiểm tra** để thử key (có hướng dẫn lấy key ngay trong app). App lấy tốc độ xe thực tế dọc tuyến rồi tính lại tuyến. Key hợp lệ thì app tự bật lớp màu giao thông trên bản đồ. |

> Các app thương mại có dữ liệu tắc đường thời gian thực vì họ thu thập GPS từ hàng triệu người dùng. VNav không có nguồn đó. Không có key TomTom, app chỉ có dự báo và báo cáo trên chính máy của bạn, không biết được tắc đường thật đang xảy ra ở nơi khác.

## Thứ tự kết quả tìm kiếm

Kết quả được chia nhóm và hiện theo thứ tự (mã: `js/rank.js`):

1. **Lịch sử**: nơi bạn đã chọn trước đây và nơi đã lưu, nếu khớp với từ đang gõ. Nhóm này hiện ngay khi gõ, không cần chờ mạng. Nơi chọn nhiều lần được xếp trên.
2. **Gần bạn**: khớp từ khoá và cách bạn không quá 10 km, gần nhất lên trước. Chưa có vị trí thì tính theo vùng bản đồ đang xem.
3. **Nơi nổi tiếng**: sân bay, ga, thành phố, điểm du lịch, bảo tàng, đảo, vườn quốc gia, nơi có trang Wikipedia…
4. **Xa hơn**: khớp từ khoá nhưng xa, gần hơn lên trước.
5. **Kết quả khác**: chỉ khớp một phần từ khoá.

Cách so khớp:

- Gõ có dấu hay không dấu đều được: "ho hoan kiem" tìm ra "Hồ Hoàn Kiếm".
- Hiểu một số viết tắt: hn, hcm, sg, bv (bệnh viện), dh (đại học), ks (khách sạn), q (quận), p (phường).
- Từ đang gõ dở được khớp theo phần đầu của từ ("phở th" khớp "Phở Thìn"). Các từ đã gõ xong phải khớp nguyên từ.
- Mỗi lần tìm, app hỏi hai lượt song song: một lượt quanh vị trí của bạn, một lượt toàn quốc theo mức độ nổi tiếng. Nhờ vậy danh sách có cả nơi gần lẫn nơi nổi tiếng.
- Với Vietmap/Goong, kết quả gợi ý chưa có toạ độ, nên không xếp được theo khoảng cách. Các kết quả đó giữ nguyên thứ tự của nhà cung cấp.

## Tìm quanh đây (cây xăng, trạm sạc, nhà hàng…)

Bấm một danh mục ở thanh trên cùng hoặc trong ô tìm kiếm:

1. **Hiện ngay** các địa điểm đã có trong phần bản đồ vừa tải, không cần chờ mạng.
2. **Lấy thêm từ hai nguồn chạy song song**, kết quả về đến đâu hiện đến đó:
   - **Nominatim** (tìm theo loại địa điểm trong khung quanh bạn): nhanh, ổn định.
   - **Overpass**: đầy đủ nhất nhưng hay quá tải. App tự thử lần lượt 4 máy chủ Overpass.
3. **Ít hơn 6 kết quả** (thường gặp ở các tỉnh) → tự mở rộng bán kính: 2/4/8 km → ×3 → tối đa 30 km.
4. "Gần đây" là quanh vị trí của bạn nếu bản đồ đang ở gần bạn, còn không thì quanh vùng bản đồ đang xem.

Dữ liệu là của OpenStreetMap, nên nơi nào chưa được ai vẽ thì không có. Ví dụ, khi viết phần này (12/2026), Bắc Ninh có nhiều trạm sạc trên bản đồ, còn Thanh Hóa gần như chưa có trạm nào.

## Tìm địa chỉ ở các tỉnh

Dữ liệu mở (OpenStreetMap) ở nhiều tỉnh còn thiếu số nhà. VNav tìm địa chỉ theo nhiều bước (mã: `js/vnaddr.js`, `addressSearch` trong `js/search.js`):

1. **Tách địa chỉ**: số nhà, ngõ/hẻm/kiệt, đường, thôn/xóm, phường/xã, quận/huyện, tỉnh. Hiểu viết tắt (P., Q., TX, TT, TP, H.) và cả địa chỉ gõ liền không dấu phẩy, ví dụ "35 ly thai to bac ninh".
2. **Tìm trong đúng tỉnh**: lấy khung ranh giới tỉnh từ OpenStreetMap rồi chỉ tìm trong đó.
   - Có sẵn bảng 34 tỉnh, thành sau sắp xếp ngày 01/07/2025 cùng các tỉnh cũ đã nhập vào. Gõ "Bắc Giang", "Thái Bình", "Nam Định"… vẫn tìm được. Địa chỉ hiển thị kèm ghi chú, ví dụ "Bắc Giang (nay thuộc Bắc Ninh)".
3. **Có đúng số nhà trên bản đồ** → ghim đúng vị trí.
4. **Chưa có số nhà** → ước lượng giữa hai số nhà lân cận cùng bên đường (chẵn/lẻ), hoặc ghim gần số gần nhất. Kết quả có nhãn **≈ Vị trí gần đúng** và ghi rõ cách ước lượng.
5. **Không có số nhà lân cận** → ghim trên con đường đó. **Không có đường** → ghim ở thôn/xã/phường.
6. Gõ tên địa điểm kèm tỉnh ("chợ nhớn bắc ninh", "vincom thanh hóa") → chỉ tìm trong tỉnh đó.

Muốn đủ số nhà như Google Maps thì cần nguồn dữ liệu thương mại có số nhà ở Việt Nam. Nhập API key **Vietmap** hoặc **Goong** trong **Cài đặt → Nguồn địa chỉ** (xem mục dưới). Google không cho dùng dữ liệu địa điểm của họ trên bản đồ không phải của Google, nên VNav không lấy dữ liệu từ Google Maps.

## Nguồn dữ liệu (mở, miễn phí, không cần API key)

- Bản đồ: © OpenStreetMap contributors, [OpenFreeMap](https://openfreemap.org)
- Vệ tinh: Esri World Imagery · Địa hình: OpenTopoMap, AWS Terrain Tiles
- Chỉ đường: thuật toán riêng của VNav trên dữ liệu OpenStreetMap (Overpass). Dự phòng: OSRM ([routing.openstreetmap.de](https://routing.openstreetmap.de) – FOSSGIS)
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

- **Không có dữ liệu tắc đường thời gian thực nếu không nhập key TomTom.** Khi đó thời gian đi là ước tính, dựa trên loại đường, giờ cao điểm và các báo cáo tắc trên máy bạn.
- Bộ tìm đường trên máy phải tải dữ liệu đường mỗi lần tìm tuyến mới (vài trăm KB đến vài MB), nên lần đầu có thể mất vài giây. Server Overpass miễn phí đôi khi quá tải; khi đó app tự dùng OSRM.
- Dữ liệu thu phí lấy từ OpenStreetMap (thẻ `toll=yes` trên đường, `barrier=toll_booth` cho trạm). Nơi nào OSM chưa ghi thì app không biết đó là đường thu phí.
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
├── js/router/worker.js   ★ thuật toán tìm đường: tải đồ thị, A*, cấm rẽ, tuyến thay thế, hướng dẫn rẽ
├── js/router/profiles.js luật đi lại & tốc độ cho ô tô / xe máy / xe đạp / đi bộ
├── js/router/traffic-model.js  dự báo giờ cao điểm theo đô thị và loại đường
├── js/router/engine.js   điều phối: bộ định tuyến trên máy ↔ OSRM, dữ liệu trực tiếp
├── js/traffic.js         báo cáo tắc đường, TomTom Traffic, phân tích đoạn tắc trên tuyến
├── js/routing.js         chỉ đường OSRM (dự phòng) + câu hướng dẫn tiếng Việt
├── js/navigation.js      dẫn đường GPS, giọng nói, cảnh báo, tính lại tuyến
├── js/drive.js           chế độ lái xe tự do
├── js/overpass.js        biển báo, camera, giới hạn tốc độ (OSM)
├── js/search.js          tìm kiếm, địa chỉ, quanh đây
├── js/vnaddr.js          tách địa chỉ Việt Nam, bảng 34 tỉnh/thành sau sáp nhập 2025
├── js/rank.js            xếp hạng kết quả tìm kiếm (lịch sử → gần → nổi tiếng → xa → khác)
├── js/icons.js           vẽ biển báo kiểu QCVN 41, mũi tên rẽ
├── js/store.js           cài đặt, địa điểm đã lưu
├── js/config.js          địa chỉ các nguồn dữ liệu
├── sw.js                 chạy ngoại tuyến, lưu đệm bản đồ
└── manifest.webmanifest  thông tin cài đặt app
```
