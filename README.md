# FitAI

FitAI là ứng dụng web giúp thiết lập mục tiêu dinh dưỡng, ghi nhật ký món ăn và theo dõi cân nặng, vận động, giấc ngủ. Đây là sản phẩm thử nghiệm; các con số và gợi ý chỉ mang tính tham khảo, không thay thế tư vấn y tế.

README này hướng dẫn cài đặt, cấu hình các dịch vụ cần thiết và sử dụng những chức năng chính.

## Mục lục

- [Yêu cầu](#yêu-cầu)
- [Cài đặt và chạy ứng dụng](#cài-đặt-và-chạy-ứng-dụng)
- [Cấu hình các dịch vụ](#cấu-hình-các-dịch-vụ)
- [Hướng dẫn sử dụng](#hướng-dẫn-sử-dụng)
- [Dữ liệu và quyền riêng tư](#dữ-liệu-và-quyền-riêng-tư)
- [Đồng bộ Android qua Health Connect](#đồng-bộ-android-qua-health-connect)
- [Xử lý sự cố thường gặp](#xử-lý-sự-cố-thường-gặp)
- [Dành cho nhà phát triển](#dành-cho-nhà-phát-triển)

## Yêu cầu

- Node.js phiên bản 20 trở lên và npm.
- Kết nối Internet để sử dụng Firebase và các tính năng Gemini.
- Một dự án Firebase nếu muốn đăng nhập và đồng bộ dữ liệu giữa các thiết bị.
- Khóa Gemini nếu muốn nhận diện món ăn và dùng trợ lý dinh dưỡng.

## Cài đặt và chạy ứng dụng

Mở PowerShell tại thư mục dự án và chạy:

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

Sau đó mở <http://localhost:3000> trên trình duyệt. Nếu cổng mặc định đang được sử dụng, đổi `PORT` trong `.env` rồi khởi động lại ứng dụng.

Ứng dụng đọc cấu hình từ `.env` mỗi khi khởi động. `.env.example` chỉ là file mẫu, không được tự nạp. Hãy sao chép file mẫu thành `.env` và điền giá trị thật cho các dịch vụ bạn định sử dụng. Không đăng tải `.env` hoặc chia sẻ khóa riêng tư.

Ở chế độ phát triển, máy chủ có thể khởi động khi thiếu một số cấu hình; tính năng cần dịch vụ chưa cấu hình sẽ không hoạt động. Chế độ production yêu cầu cấu hình Firebase hợp lệ.

## Cấu hình các dịch vụ

### Firebase: đăng nhập và đồng bộ dữ liệu

1. Tạo dự án Firebase và đăng ký một ứng dụng Web trong dự án đó.
2. Trong Firebase Authentication, bật nhà cung cấp **Email/Password**.
3. Tạo hoặc chọn cơ sở dữ liệu Firestore. Trước khi dùng dữ liệu trên môi trường thật, triển khai Firestore Rules và index theo hướng dẫn ở phần [Cấu hình Firebase khi triển khai](#cấu-hình-firebase-khi-triển-khai).
4. Điền các giá trị của dự án vào `.env`:

| Biến | Giá trị lấy từ đâu |
| --- | --- |
| `FIREBASE_PROJECT_ID` | Mã dự án Firebase |
| `FIREBASE_API_KEY` | Cấu hình ứng dụng Web Firebase |
| `FIREBASE_AUTH_DOMAIN` | Cấu hình ứng dụng Web Firebase |
| `FIREBASE_STORAGE_BUCKET` | Cấu hình ứng dụng Web Firebase |
| `FIREBASE_MESSAGING_SENDER_ID` | Cấu hình ứng dụng Web Firebase |
| `FIREBASE_APP_ID` | Cấu hình ứng dụng Web Firebase |
| `FIREBASE_MEASUREMENT_ID` | Tùy chọn; mã đo lường nếu dự án có |
| `FIREBASE_VAPID_KEY` | Tùy chọn; khóa Web Push nếu bật thông báo đẩy trên trình duyệt |

Các giá trị Firebase Web được gửi tới trình duyệt để khởi tạo Firebase; chúng không phải khóa bí mật của Gemini. Tuy vậy, quyền truy cập dữ liệu vẫn phải được bảo vệ bằng Firestore Rules. Không đặt khóa riêng tư của dịch vụ vào mã chạy trên trình duyệt.

### Gemini: trợ lý dinh dưỡng và nhận diện ảnh

Đặt khóa Google AI Studio vào `GEMINI_API_KEY`. Có thể cấu hình tên model bằng `GEMINI_CHAT_MODEL` và `GEMINI_VISION_MODEL`; nếu bỏ trống, ứng dụng sử dụng giá trị mặc định trong cấu hình.

Trợ lý dinh dưỡng và nhận diện ảnh không hoạt động nếu thiếu khóa Gemini. Người dùng phải đăng nhập để sử dụng các tính năng AI này. Nhận diện ảnh không có giới hạn lượt gọi riêng của FitAI; quota và giới hạn tốc độ do Google Gemini áp dụng vẫn có thể làm yêu cầu bị từ chối. Không đưa khóa Gemini vào file trong `public/` hoặc giao diện web.

## Hướng dẫn sử dụng

### 1. Thiết lập hồ sơ và mục tiêu

Mở **Tổng quan** và làm theo bảng câu hỏi:

1. Nhập giới tính, ngày sinh, chiều cao và cân nặng hiện tại.
2. Trả lời phần sàng lọc an toàn. Nếu bạn đang mang thai/cho con bú, có hoặc từng có rối loạn ăn uống, có bệnh lý, dùng thuốc hoặc đang theo kế hoạch của bác sĩ, ứng dụng có thể không tạo mục tiêu năng lượng tự động. Hãy hỏi chuyên gia y tế.
3. Chọn mức vận động, chế độ ăn và các dị ứng có liên quan.
4. Chọn mục tiêu cân nặng và nhập cân nặng đích.
5. Xem lại phần tóm tắt rồi tiếp tục.

Bạn có thể chọn **Tiếp tục ở chế độ khách** để xem thử ứng dụng mà không tạo tài khoản. Hồ sơ thiết lập ban đầu/bản nháp được lưu trên thiết bị hiện tại và có thể mất nếu xóa dữ liệu trình duyệt hoặc đổi thiết bị. Nhật ký món ăn, cân nặng, vận động và giấc ngủ không được lưu ở chế độ khách; hãy đăng nhập hoặc tạo tài khoản tại **Hồ sơ** để lưu và đồng bộ dữ liệu sức khỏe.

### 2. Theo dõi tổng quan hằng ngày

Trang **Tổng quan** hiển thị lượng năng lượng đã ghi, mục tiêu trong ngày, phần còn lại, các mục tiêu chất đạm/tinh bột/chất béo/chất xơ và gợi ý việc cần làm. Gợi ý bữa ăn là ý tưởng tham khảo theo hồ sơ, không phải kết quả phân tích dinh dưỡng chính xác cho khẩu phần thực tế.

### 3. Nhận diện món ăn và ghi vào nhật ký

Mở **Nhận diện món ăn**, chọn ảnh rồi bấm **Đếm và định vị vật thể bằng YOLO**. Lần đầu, trình duyệt tải model YOLOv8n COCO (khoảng 13 MB) cùng ONNX Runtime/WASM (khoảng 15 MB); model được lưu trên thiết bị. Ảnh được YOLO xử lý ngay trong trình duyệt, không gửi tới dịch vụ YOLO. Kiểm tra các khung định vị và số lượng, chỉnh lại nếu cần rồi xác nhận. Nếu model không tải/chạy được, có thể chọn tiếp tục chỉ với Gemini.

Sau đó nhập khẩu phần **mỗi đơn vị**, chọn đơn vị **g** hoặc **ml**, rồi bấm **Nhận diện món trong ảnh**. Ảnh được gửi tới máy chủ FitAI rồi Gemini để nhận diện tên món, đọc tên/nhãn sản phẩm nếu nhìn thấy trên bao bì và đếm vật chứa; Gemini không tạo số dinh dưỡng. Với kết quả từ Open Food Facts (OFF), Gemini được gọi thêm một lần để đối chiếu tên sản phẩm của OFF với ảnh; chỉ bản ghi được xác nhận mới được hiển thị. Việc xác nhận thêm này dùng thêm một yêu cầu Gemini và vẫn có thể thất bại nếu ảnh mờ, chữ nhỏ hoặc hình sản phẩm không rõ. FitAI đặt mức ngẫu nhiên thấp để kết quả ổn định hơn, nhưng ảnh mờ, chữ nhỏ hoặc món khó phân biệt vẫn có thể cho gợi ý khác nhau; độ tin cậy do Gemini trả về không phải xác suất đã kiểm chứng. Với sản phẩm đóng gói, FitAI ưu tiên dùng tên nhãn Gemini đọc được để tra OFF; USDA FoodData Central không được dùng thay cho bản ghi của sản phẩm cụ thể đó. Nếu không thấy nhãn sản phẩm, OFF được tra theo tên món. Khi máy chủ được cấu hình `FOOD_DATA_CENTRAL_API_KEY`, ứng dụng tra USDA FoodData Central cho thực phẩm cơ bản và một số món tổng hợp theo dữ liệu Foundation, SR Legacy và FNDDS. USDA không bao phủ mọi món Việt Nam/quốc tế, và dữ liệu định lượng theo khối lượng chỉ dùng cho khẩu phần g. Chọn đúng bản ghi, kiểm tra nguồn và khẩu phần rồi xác nhận trước khi thêm vào nhật ký. Nút **Chọn gợi ý và xem dinh dưỡng** chỉ chọn món hiện tại và mở dữ liệu nguồn nếu có; nó không tự lưu. Số dinh dưỡng được nhân theo số khẩu phần; ứng dụng chỉ tự điền số đó khi nhãn YOLO khớp chính xác với tên món, nếu không thì mặc định 1 để người dùng nhập lại. Nhãn lon/chai của Gemini không xác định sản phẩm cụ thể nên không tự dùng để nhân.

OFF là cơ sở dữ liệu cộng đồng và có thể không có món ăn hoặc sản phẩm Việt Nam cụ thể; USDA FoodData Central là nguồn dinh dưỡng bổ sung chứ không đảm bảo có mọi món vùng miền. FitAI chỉ dùng bản ghi khớp tên, được Gemini đối chiếu với ảnh, đủ năng lượng và không mâu thuẫn rõ với các chất đa lượng. Chất nào bản ghi không có sẽ hiển thị **Không có dữ liệu**; bạn có thể mở liên kết tra cứu web, nhập riêng các chỉ số còn thiếu theo đúng khẩu phần và xem lại trước khi lưu. Phần nhập thêm được ghi rõ **chưa xác minh**, còn các giá trị có sẵn giữ nguồn OFF/FDC; FitAI không tự tạo/đoán số liệu. Nếu không tìm thấy bản ghi phù hợp, Gemini vẫn giữ tên/nhãn nhận diện để bạn nhập toàn bộ dữ liệu từ nguồn bên ngoài. Dữ liệu theo 100 ml chỉ được dùng với khẩu phần ml; FitAI không tự đổi ml sang gram. Nếu nguồn chỉ có dữ liệu cho một khẩu phần cụ thể, chỉ quy đổi trong đúng đơn vị ghi trên bản ghi.

Để bật USDA FoodData Central, đăng ký API key tại [USDA FoodData Central API](https://fdc.nal.usda.gov/api-key-signup), rồi đặt `FOOD_DATA_CENTRAL_API_KEY` trong file `.env` phía máy chủ. Không đưa key vào JavaScript phía trình duyệt hoặc kho mã nguồn. Khi dùng dữ liệu này, FitAI dẫn liên kết tới bản ghi USDA và ghi nhận nguồn trong nhật ký.

Tên món và tên nhãn sản phẩm đọc được sẽ được gửi dưới dạng văn bản tới Open Food Facts và, nếu phù hợp với thực phẩm không đóng gói và đã cấu hình API key, USDA FoodData Central; ảnh không được gửi tới các cơ sở dữ liệu dinh dưỡng. Tham khảo [Open Food Facts](https://world.openfoodfacts.org/) và [USDA FoodData Central](https://fdc.nal.usda.gov/). Dữ liệu Open Food Facts do cộng đồng đóng góp và được cung cấp theo [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/); USDA FDC công bố dữ liệu theo CC0.

YOLOv8n COCO có thể định vị một số chai, ly/cốc, bát và các loại thực phẩm phổ biến; model không có nhãn riêng cho lon, đĩa hoặc thương hiệu như Red Bull. Kết quả đếm có thể sai, nhất là khi vật thể bị che hoặc ảnh mờ; hãy kiểm tra và sửa số lượng. YOLO không xác định thương hiệu, dung tích hay dinh dưỡng. Gemini không cân được món, biết chính xác dầu, nước sốt, công thức hoặc nguyên liệu bị che. Cân khẩu phần và đọc nhãn khi có thể.

### 4. Xem và xác nhận nhật ký

Mở **Nhật ký**, chọn ngày muốn xem bằng bộ chọn ngày hoặc nút chuyển ngày. Trang hiển thị tổng năng lượng và các chất dinh dưỡng cùng danh sách món đã ghi. Bạn có thể sửa hoặc xóa món tại danh sách.

Sau khi đã ghi đủ tất cả món và đồ uống có năng lượng trong ngày, chọn **Xác nhận đã ghi đủ trong ngày**. Đây là xác nhận của chính bạn, không phải ứng dụng tự kiểm chứng. Nếu sửa hoặc xóa món sau đó, cần xác nhận lại ngày đó. Trạng thái xác nhận được dùng trong phần đánh giá kế hoạch.

### 5. Theo dõi lộ trình và điều chỉnh kế hoạch

Trang **Lộ trình** cho biết mục tiêu, tiến độ, thời gian ước tính và các giai đoạn tham khảo. Thời gian không phải cam kết. Phần **Hiệu chỉnh kế hoạch** cần tối thiểu 14 ngày dữ liệu phù hợp, gồm cân nặng và nhật ký đã xác nhận, trước khi đưa ra đánh giá. Đề xuất không tự thay đổi mục tiêu của bạn.

### 6. Ghi cân nặng, vận động, giấc ngủ và stress

Đăng nhập rồi mở **Hồ sơ**:

- **Lịch sử cân nặng:** chọn ngày và nhập số đo kg. Mỗi ngày chỉ lưu một số đo; lưu lại cùng ngày sẽ cập nhật số cũ. Biểu đồ có trung bình trượt 7 ngày khi khoảng đó có ít nhất 3 lần đo.
- **Vận động hằng ngày:** nhập số bước và số phút vận động cường độ vừa đến mạnh. Tóm tắt cần tối thiểu 4 ngày dữ liệu; mức TDEE tham khảo chỉ để đối chiếu, không tự đổi mục tiêu calorie.
- **Giấc ngủ và stress:** nhập số giờ ngủ và mức stress từ 1 đến 5. Nhận xét xu hướng cần ít nhất 4 ngày và chỉ để tham khảo.

Các số liệu ngắn hạn có thể dao động và không phải chẩn đoán y khoa.

### 7. Dùng trợ lý AI và thông báo

Trong **Hồ sơ**, người dùng đã đăng nhập có thể hỏi trợ lý dinh dưỡng về cách áp dụng mục tiêu. Câu trả lời AI chỉ để tham khảo, không thay thế bác sĩ và không tự sửa kế hoạch.

Bạn cũng có thể bật quyền thông báo của trình duyệt, gửi thông báo thử và thiết lập giờ nhắc ghi nhật ký, cân nặng, vận động hoặc giấc ngủ/stress. Đây là tính năng thông báo cục bộ của trình duyệt/PWA; ứng dụng kiểm tra nhắc nhở khi đang được mở hoặc sử dụng, nên không đảm bảo gửi đúng giờ khi ứng dụng/trình duyệt đã đóng. Trình duyệt cũng cần được cấp quyền thông báo.

### 8. Quản lý tài khoản

Trong **Hồ sơ**, bạn có thể tạo tài khoản hoặc đăng nhập bằng email/mật khẩu, yêu cầu đặt lại mật khẩu, đăng xuất, tải dữ liệu hoặc xóa tài khoản. Email xác minh có thể được gửi theo trạng thái tài khoản.

Xóa tài khoản là thao tác vĩnh viễn, cần nhập lại mật khẩu và không thể hoàn tác. Nếu mạng hoặc quyền Firestore gặp lỗi trong quá trình xóa, một phần dữ liệu có thể đã bị xóa trong khi tài khoản vẫn còn; hãy làm theo thông báo trong ứng dụng và thử hoàn tất lại khi vẫn đăng nhập được.

### 9. Đồng bộ Android qua Health Connect

Ứng dụng Android FitAI Health Connect là ứng dụng đồng hành tối giản. Luồng dữ liệu là **ứng dụng ghi sức khỏe trên điện thoại → Health Connect → FitAI Health Connect → Firebase/Firestore → trang Hồ sơ trên website**. Việc đồng bộ được kiểm tra khi ứng dụng đang mở; không có dịch vụ nền.

#### Thiết lập Firebase cho Android

1. Dùng **cùng dự án Firebase** mà website đang dùng, không tạo dự án riêng. Trong Authentication, bật **Email/Password**; tài khoản Android và website là cùng tài khoản.
2. Trong Firebase Console, mở **Project settings → Your apps → Add app → Android**. Đăng ký package name chính xác `vn.fitai.healthconnect`.
3. Tải `google-services.json` do Firebase cấp và đặt tại `android/app/google-services.json`. Tệp này không được commit và đã được thêm vào `.gitignore`; không thay bằng service account hoặc khóa Admin.
4. Triển khai Rules của repository vào cùng dự án Firebase trước khi đồng bộ:

   ```powershell
   npm run firebase:deploy:rules
   ```

Website cần cấu hình `.env` trỏ tới chính dự án Firebase đó. Firebase Android config được cấp riêng cho ứng dụng Android; không tự đoán/copy giá trị từ môi trường khác.

#### Cài SDK và build bằng PowerShell/VS Code

Cần JDK 17, Android SDK command-line tools, Android platform 36 và Gradle 8.11.1 (đã ghim trong Gradle Wrapper). Android Studio không bắt buộc. Cài Android SDK bằng công cụ command-line chính thức của Android, rồi cấu hình biến môi trường (đổi đường dẫn theo máy):

```powershell
$env:ANDROID_HOME = "C:\Android\Sdk"
$env:Path += ";$env:ANDROID_HOME\platform-tools;$env:ANDROID_HOME\cmdline-tools\latest\bin"
sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.0.0"
.\android\gradlew.bat -p android --version
```

Từ thư mục gốc repository, build APK debug, rồi cài vào điện thoại đã kết nối USB và bật USB debugging:

```powershell
.\android\gradlew.bat -p android :app:assembleDebug
adb install -r android\app\build\outputs\apk\debug\app-debug.apk
```

Mở **FitAI Health Connect** trên điện thoại, đăng nhập bằng tài khoản website và cấp đủ quyền đọc Health Connect. Ứng dụng sẽ tự đồng bộ dữ liệu 30 ngày khi được mở/đưa lên foreground, tối đa một lần mỗi 15 phút cho mỗi tài khoản; người dùng vẫn có thể chủ động bấm **Đồng bộ ngay** bất cứ lúc nào. Có thể mở `android/` làm workspace trong VS Code và dùng terminal tích hợp để chạy cùng các lệnh trên. Thiếu `google-services.json` thì mã vẫn có thể được build để kiểm tra, nhưng ứng dụng không thể kết nối Firebase.

Trong môi trường hiện dùng để kiểm tra repository này chưa có JDK, Gradle, Android SDK hoặc `adb`, vì vậy APK chưa được build/cài thử tại đây. Hãy chạy các lệnh trên sau khi cài toolchain để xác nhận build trên máy đích.

#### Quyền, dữ liệu và giới hạn

- Ứng dụng xin quyền chỉ đọc cho bước chân, phiên tập, cân nặng và phiên ngủ. Quyền có thể xem/thu hồi trong cài đặt Health Connect. Việc đọc và ghi Firestore chỉ diễn ra khi app đang mở/được đưa lên foreground sau khi đăng nhập và cấp quyền; không xin quyền chạy nền, không dùng worker định kỳ. Nút **Đồng bộ ngay** cho phép yêu cầu đồng bộ thủ công, kể cả khi lần tự đồng bộ gần nhất chưa quá 15 phút.
- Một số phiên bản Android cần cài/cập nhật Health Connect riêng. Cho phép các ứng dụng sức khỏe mong muốn ghi dữ liệu vào Health Connect trước khi đồng bộ; nếu không có dữ liệu nguồn, FitAI không thể tự tạo dữ liệu sức khỏe.
- Mỗi lần đồng bộ cập nhật tối đa 30 ngày gần nhất vào collection `healthConnectEntries`, một tài liệu riêng cho từng UID/ngày. Các dữ liệu cân nặng, vận động, giấc ngủ được nhập thủ công trong website vẫn nằm ở các collection riêng và không bị ghi đè.
- Trang **Hồ sơ** hiển thị bảng riêng **Dữ liệu đồng bộ từ Health Connect**. Lỗi đăng nhập, quyền Firestore hoặc kết nối sẽ được báo tại ứng dụng/trang tương ứng. Dữ liệu chỉ hiển thị khi tài khoản đăng nhập trên điện thoại và website cùng UID Firebase.
- Trợ lý chat AI có thể nhận bản tóm tắt Health Connect của ngày hiện tại khi bạn đã đồng bộ, cùng nhật ký ăn thủ công của FitAI. Hai nguồn được giữ riêng: bước chân/phút vận động/cân nặng/giấc ngủ không bị cộng vào calories hay ghi đè mục nhập thủ công; chỉ gửi các chỉ số cần thiết của ngày hiện tại cùng mục tiêu dinh dưỡng tới Gemini.
- Đây là MVP thử nghiệm trên điện thoại Android thật; khả năng tương thích phụ thuộc phiên bản Android, nhà cung cấp Health Connect và ứng dụng ghi dữ liệu. Thời lượng vận động được tổng hợp từ phiên tập; thời gian ngủ gán theo ngày kết thúc phiên; cân nặng chọn lần đo mới nhất trong ngày. Dữ liệu ngày không có số đo được giữ trống.
- Việc ghi món ăn vẫn là thao tác thủ công trên website. Ứng dụng này không đồng bộ thức ăn, không nhập dữ liệu từ Apple Health/HealthKit và không tự chạy đồng bộ khi đóng ứng dụng.

## Dữ liệu và quyền riêng tư

- Chế độ khách chỉ lưu hồ sơ thiết lập ban đầu/bản nháp trên thiết bị; nhật ký thực phẩm, cân nặng, vận động và giấc ngủ yêu cầu đăng nhập và được lưu theo UID Firebase.
- Khi đăng nhập, hồ sơ và lịch sử sức khỏe được lưu theo UID Firebase của tài khoản.
- Tạo tài khoản từ trạng thái khách sẽ chuyển bản nháp onboarding theo luồng ứng dụng; không nên mặc định rằng toàn bộ lịch sử khách sẽ tự đồng bộ.
- Bản xuất dữ liệu JSON gồm hồ sơ, nhật ký thực phẩm, cân nặng, vận động, sức khỏe/giấc ngủ và trạng thái xác nhận nhật ký.
- Dữ liệu Health Connect chỉ được đọc theo quyền người dùng và tự đồng bộ khi app Android đang mở hoặc khi người dùng bấm nút; dữ liệu nhập được tách riêng khỏi các mục nhập thủ công. Bản xuất/xóa tài khoản trên website cũng bao gồm các bản ghi Health Connect.
- YOLO chạy trên thiết bị sau khi tải model từ Hugging Face; ảnh không được gửi tới dịch vụ YOLO. Ảnh chỉ được gửi tới máy chủ FitAI/Gemini khi người dùng bấm nhận diện. Khóa Gemini được giữ ở phía máy chủ.
- Model YOLOv8n COCO được cung cấp dưới giấy phép AGPL-3.0 theo dự án Ultralytics; kiểm tra điều khoản giấy phép trước khi phân phối hoặc dùng thương mại. Model ONNX được tải từ [Hugging Face](https://huggingface.co/salim4n/yolov8n-detect-onnx).
- Dữ liệu dinh dưỡng, BMI, TDEE, thời gian đạt mục tiêu và gợi ý AI là ước tính, không phải lời khuyên y tế.

## Xử lý sự cố thường gặp

| Tình huống | Cách kiểm tra |
| --- | --- |
| Không mở được trang | Kiểm tra `npm run dev` còn chạy không và mở đúng địa chỉ `http://localhost:3000`. Nếu cổng đã bận, đổi `PORT` trong `.env`. |
| Báo thiếu cấu hình Firebase hoặc không đăng nhập được | Kiểm tra các biến `FIREBASE_...`, xác nhận chúng thuộc cùng một dự án Firebase và đã bật Email/Password Authentication. Khởi động lại server sau khi sửa `.env`. |
| Không dùng được chat hoặc nhận diện ảnh | Kiểm tra `GEMINI_API_KEY`, cấu hình quyền truy cập Gemini và đăng nhập tài khoản. Ảnh nhận diện có giới hạn kích thước 5 MB. |
| Dữ liệu không đồng bộ giữa thiết bị | Kiểm tra trạng thái đăng nhập, cấu hình Firebase và Firestore Rules. Chế độ khách chỉ lưu hồ sơ thiết lập ban đầu trên thiết bị, không lưu nhật ký sức khỏe. |
| Không nhận thông báo | Cấp quyền thông báo cho trình duyệt, kiểm tra trạng thái bảo mật/PWA trong trang Hồ sơ và bật các nhắc nhở mong muốn. |

## Dành cho nhà phát triển

### Lệnh thường dùng

```bash
npm run dev                 # Chạy server với chế độ theo dõi thay đổi
npm start                   # Chạy server
npm run check               # Kiểm tra cú pháp các module chính
npm test                    # Chạy kiểm thử Node.js
npm run test:e2e             # Chạy kiểm thử trình duyệt với Firebase Emulator
npm run test:security        # Kiểm tra Firestore Rules tĩnh và bằng emulator
.\android\gradlew.bat -p android :app:assembleDebug # Build Android debug APK (JDK/Android SDK cần cài riêng)
```

Kiểm thử Firestore Emulator cần Java 11 trở lên và lệnh `java` có trong `PATH`. Các lệnh E2E khởi động Firebase Authentication và Firestore emulator với project `demo-fitai`; phản hồi Gemini được giả lập để kiểm thử không phụ thuộc dịch vụ bên ngoài.

### Cấu hình Firebase khi triển khai

Các quy tắc nằm trong `firestore.rules` và từ chối các collection không được khai báo. Đảm bảo `.env` và `.firebaserc` trỏ tới cùng một dự án. Có thể tạo `.firebaserc` từ `.firebaserc.example`, sau đó thay mã dự án mẫu bằng mã dự án Firebase của bạn.

Triển khai Rules:

```bash
npm run firebase:deploy:rules
```

Triển khai Rules và index cần thiết cho truy vấn nhật ký:

```bash
npm run firebase:deploy:firestore
```

Trước khi phát hành, kiểm tra Authentication provider, Firestore Rules/index, cấu hình production và thử xuất/xóa dữ liệu bằng tài khoản thử nghiệm không phải production. Bộ giới hạn request mặc định chỉ lưu trạng thái trong từng tiến trình; nếu chạy nhiều bản server, cần dùng kho giới hạn dùng chung. Khi `NODE_ENV=production`, `npm start` kiểm tra cấu hình bắt buộc. `/healthz` chỉ kiểm tra tiến trình còn hoạt động; `/readyz` trả HTTP 503 nếu cấu hình production bắt buộc chưa đầy đủ. Ở chế độ phát triển, thiếu cấu hình tích hợp không làm ứng dụng guest-mode bị đánh dấu chưa sẵn sàng.

### Cấu trúc dự án

```text
FitAI/
├── public/                 # Tài nguyên và mã chạy trên trình duyệt
├── src/
│   ├── config/             # Cấu hình môi trường và đường dẫn
│   ├── controllers/        # Xử lý yêu cầu HTTP
│   ├── middleware/         # Middleware Express
│   ├── routes/             # Khai báo route
│   ├── services/           # Logic nghiệp vụ
│   └── app.js              # Khởi tạo ứng dụng Express
├── tests/                  # Kiểm thử tự động
├── views/                  # Giao diện EJS
├── .env.example            # Mẫu biến môi trường; cần sao chép thành .env
├── server.js               # Điểm khởi chạy server
└── package.json
```
