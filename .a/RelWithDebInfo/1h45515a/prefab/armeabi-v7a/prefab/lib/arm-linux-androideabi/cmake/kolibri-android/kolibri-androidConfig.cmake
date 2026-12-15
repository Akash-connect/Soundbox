if(NOT TARGET kolibri-android::kolibri)
add_library(kolibri-android::kolibri STATIC IMPORTED)
set_target_properties(kolibri-android::kolibri PROPERTIES
    IMPORTED_LOCATION "C:/Users/ADMIN/.gradle/caches/9.4.1/transforms/3084c09dde45a9bda35064c7f8063ebe/transformed/kolibri-android-0.3.0/prefab/modules/kolibri/libs/android.armeabi-v7a/libkolibri.a"
    INTERFACE_INCLUDE_DIRECTORIES "C:/Users/ADMIN/.gradle/caches/9.4.1/transforms/3084c09dde45a9bda35064c7f8063ebe/transformed/kolibri-android-0.3.0/prefab/modules/kolibri/include"
    INTERFACE_LINK_LIBRARIES ""
)
endif()

