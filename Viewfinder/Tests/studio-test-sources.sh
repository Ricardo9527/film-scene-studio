# Shared by the standalone Swift tests. The caller sets src to Viewfinder.
# Keep photo-save independent of AppStore and the UI layers.
archive_sources=(
  "$src"/Mac/{Models,SceneHierarchy,ReferenceFrames,ProjectArchive,ProjectStorage}.swift
  "$src"/Mac/{SinglePhoto,AtlasPose*,LinearDepth,SceneZIP,Generation,Splats,Credits}.swift
)
store_sources=("${archive_sources[@]}" "$src"/Mac/{AtlasKeyStore,ChiselArchive,AppStore}.swift)
video_sources=("${store_sources[@]}" "$src"/Mac/{VideoExport,StudioTheme}.swift)
viewport_sources=("${store_sources[@]}" "$src"/Mac/{Viewport,StudioTheme}.swift)
