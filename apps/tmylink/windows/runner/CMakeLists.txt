cmake_minimum_required(VERSION 3.14)
project(runner LANGUAGES CXX)

# Define the application target. To change its name, change BINARY_NAME in the
# top-level CMakeLists.txt, not the value here, or `flutter run` will no longer
# work.
#
# Any new source files that you add to the application should be added here.
add_executable(${BINARY_NAME} WIN32
  "autostart.cpp"
  "flutter_window.cpp"
  "main.cpp"
  "single_instance.cpp"
  "tray_icon.cpp"
  "update_badge.cpp"
  "utils.cpp"
  "win32_window.cpp"
  "${FLUTTER_MANAGED_DIR}/generated_plugin_registrant.cc"
  "Runner.rc"
  "runner.exe.manifest"
)

# Apply the standard set of build settings. This can be removed for applications
# that need different build settings.
apply_standard_settings(${BINARY_NAME})

# Add preprocessor definitions for the build version.
# tsutmylink: chuỗi FileVersion/ProductVersion 4 phần `YY.M.DDNN.0` (VERSIONING.md 2.2, DISTRIBUTION_TRUST 1.1 điểm 4), không phải
# "x.y.z+build". Flutter đọc `--build-name=26.12.0201` thành PATCH=201 (số) ⇒ đệm lại 4 chữ số cho chuỗi; phần số (FILEVERSION)
# giữ 26,12,201,0. Phát hành dựng với `--build-number=0` (packaging/windows/build.ps1 kiểm lại trên .exe thật).
set(TMY_PATCH4 "000${FLUTTER_VERSION_PATCH}")
string(LENGTH "${TMY_PATCH4}" TMY_PATCH4_LEN)
math(EXPR TMY_PATCH4_START "${TMY_PATCH4_LEN} - 4")
string(SUBSTRING "${TMY_PATCH4}" ${TMY_PATCH4_START} 4 TMY_PATCH4)
target_compile_definitions(${BINARY_NAME} PRIVATE "FLUTTER_VERSION=\"${FLUTTER_VERSION_MAJOR}.${FLUTTER_VERSION_MINOR}.${TMY_PATCH4}.${FLUTTER_VERSION_BUILD}\"")
target_compile_definitions(${BINARY_NAME} PRIVATE "FLUTTER_VERSION_MAJOR=${FLUTTER_VERSION_MAJOR}")
target_compile_definitions(${BINARY_NAME} PRIVATE "FLUTTER_VERSION_MINOR=${FLUTTER_VERSION_MINOR}")
target_compile_definitions(${BINARY_NAME} PRIVATE "FLUTTER_VERSION_PATCH=${FLUTTER_VERSION_PATCH}")
target_compile_definitions(${BINARY_NAME} PRIVATE "FLUTTER_VERSION_BUILD=${FLUTTER_VERSION_BUILD}")

# Disable Windows macros that collide with C++ standard library functions.
target_compile_definitions(${BINARY_NAME} PRIVATE "NOMINMAX")
# Mã nguồn runner là UTF-8 (chú thích tiếng Việt); chỉ áp cho C++, không truyền sang rc.exe.
target_compile_options(${BINARY_NAME} PRIVATE "$<$<COMPILE_LANGUAGE:CXX>:/utf-8>")

# Add dependency libraries and include directories. Add any application-specific
# dependencies here.
target_link_libraries(${BINARY_NAME} PRIVATE flutter flutter_wrapper_app)
target_link_libraries(${BINARY_NAME} PRIVATE "dwmapi.lib")
target_include_directories(${BINARY_NAME} PRIVATE "${CMAKE_SOURCE_DIR}")

# Run the Flutter tool portions of the build. This must not be removed.
add_dependencies(${BINARY_NAME} flutter_assemble)
