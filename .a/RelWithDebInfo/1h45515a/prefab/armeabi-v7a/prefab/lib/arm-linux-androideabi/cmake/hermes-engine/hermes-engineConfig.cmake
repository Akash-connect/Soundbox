if(NOT TARGET hermes-engine::hermesvm)
add_library(hermes-engine::hermesvm SHARED IMPORTED)
set_target_properties(hermes-engine::hermesvm PROPERTIES
    IMPORTED_LOCATION "C:/Users/ADMIN/.gradle/caches/9.4.1/transforms/9e2c03b2f06c41d53159689eccaa5b6c/transformed/hermes-android-260318099.0.5-release/prefab/modules/hermesvm/libs/android.armeabi-v7a/libhermesvm.so"
    INTERFACE_INCLUDE_DIRECTORIES "C:/Users/ADMIN/.gradle/caches/9.4.1/transforms/9e2c03b2f06c41d53159689eccaa5b6c/transformed/hermes-android-260318099.0.5-release/prefab/modules/hermesvm/include"
    INTERFACE_LINK_LIBRARIES ""
)
endif()

