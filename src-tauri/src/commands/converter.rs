//! Yerel Dosya Dönüştürücü & Temel PDF İşlemleri:
//! - Görsel dönüşümleri (`image` crate): PNG, JPEG (kalite + beyaz arka plan alfa birleştirme),
//!   WEBP ve çoklu boyutlu ICO (16/32/48/256 px veya tekli 256×256).
//! - Görsel → PDF: Seçilen PNG/JPEG/WEBP/ICO görsellerini tek bir PDF belgesinde birleştirir.
//! - Temel PDF işlemleri (`lopdf`): Çoklu PDF birleştirme ve sayfa aralığına göre PDF ayırma.
//! - Klasörde Göster: Çıktı dosyasını Windows Gezgini içinde seçili olarak açar.

use chrono::Utc;
use image::codecs::ico::{IcoEncoder, IcoFrame};
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, ExtendedColorType, GenericImage, ImageFormat, RgbImage, RgbaImage};
use lopdf::{dictionary, Dictionary, Document, Error as LopdfError, Object, ObjectId, Stream};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::fs::{self, File};
use std::io::BufWriter;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversionBatchResult {
    pub output_paths: Vec<String>,
    pub primary_path: String,
    pub output_dir: String,
    pub count: usize,
}

#[tauri::command]
pub async fn convert_image(
    input_path: String,
    output_path: String,
    target_format: String,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        convert_single_image_to_path(
            Path::new(&input_path),
            Path::new(&output_path),
            &target_format,
            88,
            true,
        )
    })
    .await
    .map_err(|e| format!("Görev hatası: {e}"))?
}

#[tauri::command]
pub async fn convert_images(
    input_paths: Vec<String>,
    target_format: String,
    jpeg_quality: Option<u8>,
    ico_multi_size: Option<bool>,
    output_dir: Option<String>,
) -> Result<ConversionBatchResult, String> {
    if input_paths.is_empty() {
        return Err("Dönüştürülecek dosya seçilmedi".to_string());
    }

    tokio::task::spawn_blocking(move || {
        let quality = jpeg_quality.unwrap_or(88).clamp(10, 100);
        let multi_ico = ico_multi_size.unwrap_or(true);
        let ext = normalize_image_ext(&target_format)?;
        let custom_dir = normalize_optional_dir(output_dir.as_deref())?;

        let mut outputs = Vec::with_capacity(input_paths.len());

        for raw_in in &input_paths {
            let src = Path::new(raw_in);
            if !src.exists() {
                return Err(format!("Kaynak dosya bulunamadı: {}", src.display()));
            }

            let out_path = resolve_unique_output_path(src, custom_dir.as_deref(), ext)?;
            convert_single_image_to_path(src, &out_path, ext, quality, multi_ico)?;
            outputs.push(out_path.to_string_lossy().to_string());
        }

        let primary_path = outputs.first().cloned().unwrap_or_default();
        let out_folder = Path::new(&primary_path)
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();

        Ok(ConversionBatchResult {
            count: outputs.len(),
            output_paths: outputs,
            primary_path,
            output_dir: out_folder,
        })
    })
    .await
    .map_err(|e| format!("Dönüştürme görev hatası: {e}"))?
}

#[tauri::command]
pub async fn images_to_pdf(
    input_paths: Vec<String>,
    jpeg_quality: Option<u8>,
    output_dir: Option<String>,
) -> Result<ConversionBatchResult, String> {
    if input_paths.is_empty() {
        return Err("PDF oluşturmak için en az bir görsel seçin".to_string());
    }

    tokio::task::spawn_blocking(move || {
        let quality = jpeg_quality.unwrap_or(88).clamp(20, 100);
        let custom_dir = normalize_optional_dir(output_dir.as_deref())?;

        let first_src = Path::new(&input_paths[0]);
        let base_dir = match &custom_dir {
            Some(d) => d.clone(),
            None => first_src
                .parent()
                .ok_or_else(|| "Çıktı klasörü belirlenemedi".to_string())?
                .to_path_buf(),
        };

        let stamp = Utc::now().format("%Y%m%d_%H%M%S");
        let base_stem = if input_paths.len() == 1 {
            first_src
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("gorsel")
                .to_string()
        } else {
            format!("gorseller_{stamp}")
        };

        let out_path = unique_path_in_dir(&base_dir, &base_stem, "pdf");

        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let mut page_refs: Vec<Object> = Vec::with_capacity(input_paths.len());

        for raw_in in &input_paths {
            let src = Path::new(raw_in);
            let dyn_img = image::open(src)
                .map_err(|e| format!("Görsel okunamadı ({}): {e}", src.display()))?;
            let rgb = composite_rgba_on_white(&dyn_img);
            let (w, h) = rgb.dimensions();
            if w == 0 || h == 0 {
                continue;
            }

            let mut jpeg_bytes = Vec::new();
            JpegEncoder::new_with_quality(&mut jpeg_bytes, quality)
                .encode_image(&rgb)
                .map_err(|e| format!("PDF görsel sıkıştırma hatası: {e}"))?;

            // A4 genişliğini (595.28 pt) baz alarak en-boy oranını koru
            let page_w: f64 = 595.28;
            let page_h: f64 = (page_w * (h as f64) / (w as f64)).max(72.0);

            let img_stream = Stream::new(
                dictionary! {
                    "Type" => "XObject",
                    "Subtype" => "Image",
                    "Width" => w as i64,
                    "Height" => h as i64,
                    "ColorSpace" => "DeviceRGB",
                    "BitsPerComponent" => 8,
                    "Filter" => "DCTDecode",
                },
                jpeg_bytes,
            );
            let img_id = doc.add_object(img_stream);

            let resources_id = doc.add_object(dictionary! {
                "XObject" => dictionary! {
                    "Im1" => img_id,
                },
            });

            let draw_ops = format!("q {page_w:.2} 0 0 {page_h:.2} 0 0 cm /Im1 Do Q\n");
            let content_id = doc.add_object(Stream::new(dictionary! {}, draw_ops.into_bytes()));

            let page_id = doc.add_object(dictionary! {
                "Type" => "Page",
                "Parent" => pages_id,
                "MediaBox" => vec![
                    Object::Integer(0),
                    Object::Integer(0),
                    Object::Real(page_w),
                    Object::Real(page_h),
                ],
                "Resources" => resources_id,
                "Contents" => content_id,
            });
            page_refs.push(Object::Reference(page_id));
        }

        if page_refs.is_empty() {
            return Err("Geçerli görsel sayfası oluşturulamadı".to_string());
        }

        let page_count = page_refs.len() as i64;
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {
                "Type" => "Pages",
                "Kids" => page_refs,
                "Count" => page_count,
            }),
        );

        let catalog_id = doc.add_object(dictionary! {
            "Type" => "Catalog",
            "Pages" => pages_id,
        });
        doc.trailer.set("Root", catalog_id);

        doc.save(&out_path)
            .map_err(|e| format!("PDF kaydedilemedi: {e}"))?;

        let out_str = out_path.to_string_lossy().to_string();
        Ok(ConversionBatchResult {
            output_paths: vec![out_str.clone()],
            primary_path: out_str,
            output_dir: base_dir.to_string_lossy().to_string(),
            count: 1,
        })
    })
    .await
    .map_err(|e| format!("Görsel->PDF görev hatası: {e}"))?
}

#[tauri::command]
pub async fn get_pdf_page_count(input_path: String) -> Result<u32, String> {
    tokio::task::spawn_blocking(move || {
        let doc = Document::load(&input_path).map_err(|e| format!("PDF okunamadı: {e}"))?;
        Ok(doc.get_pages().len() as u32)
    })
    .await
    .map_err(|e| format!("PDF okuma görev hatası: {e}"))?
}

#[tauri::command]
pub async fn merge_pdfs(
    input_paths: Vec<String>,
    output_dir: Option<String>,
) -> Result<ConversionBatchResult, String> {
    if input_paths.len() < 2 {
        return Err("PDF birleştirme için en az 2 PDF dosyası seçin".to_string());
    }

    tokio::task::spawn_blocking(move || {
        let custom_dir = normalize_optional_dir(output_dir.as_deref())?;
        let first_src = Path::new(&input_paths[0]);
        let base_dir = match &custom_dir {
            Some(d) => d.clone(),
            None => first_src
                .parent()
                .ok_or_else(|| "Çıktı klasörü belirlenemedi".to_string())?
                .to_path_buf(),
        };

        let mut docs = Vec::with_capacity(input_paths.len());
        for p in &input_paths {
            let doc = Document::load(p).map_err(|e| format!("PDF yüklenemedi ({p}): {e}"))?;
            docs.push(doc);
        }

        let mut merged = merge_pdf_documents(docs)?;
        merged.prune_objects();
        merged.compress();

        let stamp = Utc::now().format("%Y%m%d_%H%M%S");
        let out_path = unique_path_in_dir(&base_dir, &format!("birlestirilmis_{stamp}"), "pdf");
        merged
            .save(&out_path)
            .map_err(|e| format!("Birleştirilmiş PDF kaydedilemedi: {e}"))?;

        let out_str = out_path.to_string_lossy().to_string();
        Ok(ConversionBatchResult {
            output_paths: vec![out_str.clone()],
            primary_path: out_str,
            output_dir: base_dir.to_string_lossy().to_string(),
            count: 1,
        })
    })
    .await
    .map_err(|e| format!("PDF birleştirme görev hatası: {e}"))?
}

#[tauri::command]
pub async fn split_pdf(
    input_path: String,
    page_range: Option<String>,
    output_dir: Option<String>,
) -> Result<ConversionBatchResult, String> {
    tokio::task::spawn_blocking(move || {
        let src = Path::new(&input_path);
        if !src.exists() {
            return Err("Kaynak PDF bulunamadı".to_string());
        }

        let custom_dir = normalize_optional_dir(output_dir.as_deref())?;
        let base_dir = match &custom_dir {
            Some(d) => d.clone(),
            None => src
                .parent()
                .ok_or_else(|| "Çıktı klasörü belirlenemedi".to_string())?
                .to_path_buf(),
        };

        let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("belge");

        let base_doc =
            Document::load(src).map_err(|e| format!("PDF açılamadı ({}): {e}", src.display()))?;
        let total_pages = base_doc.get_pages().len() as u32;
        if total_pages == 0 {
            return Err("PDF belgesinde sayfa bulunamadı".to_string());
        }

        let spec = page_range.unwrap_or_default();
        let trimmed = spec.trim();

        // Boş veya "all" ise her sayfayı ayrı bir PDF olarak dışa aktar
        if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("all") {
            let mut outputs = Vec::with_capacity(total_pages as usize);
            for page_no in 1..=total_pages {
                let mut clone_doc = base_doc.clone();
                let to_delete: Vec<u32> = (1..=total_pages).filter(|&p| p != page_no).collect();
                if !to_delete.is_empty() {
                    clone_doc.delete_pages(&to_delete);
                }
                clone_doc.prune_objects();
                clone_doc.renumber_objects();

                let out_path =
                    unique_path_in_dir(&base_dir, &format!("{stem}_sayfa_{page_no}"), "pdf");
                clone_doc
                    .save(&out_path)
                    .map_err(|e| format!("Sayfa {page_no} kaydedilemedi: {e}"))?;
                outputs.push(out_path.to_string_lossy().to_string());
            }

            let primary_path = outputs.first().cloned().unwrap_or_default();
            return Ok(ConversionBatchResult {
                count: outputs.len(),
                output_paths: outputs,
                primary_path,
                output_dir: base_dir.to_string_lossy().to_string(),
            });
        }

        // Belirli sayfa aralığı ("1-3, 5" vb.) tek bir yeni PDF olarak çıkarılır
        let keep_pages = parse_page_range(trimmed, total_pages)?;
        let mut out_doc = base_doc;
        let to_delete: Vec<u32> = (1..=total_pages)
            .filter(|p| !keep_pages.contains(p))
            .collect();
        if !to_delete.is_empty() {
            out_doc.delete_pages(&to_delete);
        }
        out_doc.prune_objects();
        out_doc.renumber_objects();

        let out_path = unique_path_in_dir(&base_dir, &format!("{stem}_secili"), "pdf");
        out_doc
            .save(&out_path)
            .map_err(|e| format!("Ayrılan PDF kaydedilemedi: {e}"))?;

        let out_str = out_path.to_string_lossy().to_string();
        Ok(ConversionBatchResult {
            output_paths: vec![out_str.clone()],
            primary_path: out_str,
            output_dir: base_dir.to_string_lossy().to_string(),
            count: 1,
        })
    })
    .await
    .map_err(|e| format!("PDF ayırma görev hatası: {e}"))?
}

#[tauri::command]
pub fn reveal_in_folder(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if !target.exists() {
        return Err("Dosya veya klasör bulunamadı".to_string());
    }

    #[cfg(windows)]
    {
        let canonical = fs::canonicalize(target).unwrap_or_else(|_| target.to_path_buf());
        // "\\?\" UNC önekini explorer.exe için temizle
        let clean = canonical
            .to_string_lossy()
            .trim_start_matches(r"\\?\")
            .to_string();

        if canonical.is_file() {
            std::process::Command::new("explorer.exe")
                .arg(format!("/select,{clean}"))
                .spawn()
                .map_err(|e| format!("Klasör açılamadı: {e}"))?;
        } else {
            std::process::Command::new("explorer.exe")
                .arg(clean)
                .spawn()
                .map_err(|e| format!("Klasör açılamadı: {e}"))?;
        }
        Ok(())
    }

    #[cfg(not(windows))]
    {
        let _ = target;
        Err("Bu özellik şu an yalnızca Windows üzerinde destekleniyor".to_string())
    }
}

// ============================================================
// Yardımcı Fonksiyonlar
// ============================================================

fn normalize_image_ext(format: &str) -> Result<&'static str, String> {
    match format.trim().to_ascii_lowercase().as_str() {
        "png" => Ok("png"),
        "jpg" | "jpeg" => Ok("jpg"),
        "webp" => Ok("webp"),
        "ico" => Ok("ico"),
        other => Err(format!("Desteklenmeyen görsel formatı: {other}")),
    }
}

fn normalize_optional_dir(dir: Option<&str>) -> Result<Option<PathBuf>, String> {
    match dir.map(str::trim) {
        Some(d) if !d.is_empty() => {
            let p = PathBuf::from(d);
            fs::create_dir_all(&p).map_err(|e| format!("Çıktı klasörü oluşturulamadı: {e}"))?;
            Ok(Some(p))
        }
        _ => Ok(None),
    }
}

fn unique_path_in_dir(dir: &Path, stem: &str, ext: &str) -> PathBuf {
    let candidate = dir.join(format!("{stem}.{ext}"));
    if !candidate.exists() {
        return candidate;
    }
    for idx in 1..10_000 {
        let alt = dir.join(format!("{stem}_{idx}.{ext}"));
        if !alt.exists() {
            return alt;
        }
    }
    dir.join(format!("{stem}_kopis.{ext}"))
}

fn resolve_unique_output_path(
    src: &Path,
    custom_dir: Option<&Path>,
    ext: &str,
) -> Result<PathBuf, String> {
    let parent = match custom_dir {
        Some(d) => d,
        None => src
            .parent()
            .ok_or_else(|| "Kaynak dosya klasörü okunamadı".to_string())?,
    };
    let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("dosya");

    let direct = parent.join(format!("{stem}.{ext}"));
    if direct != src && !direct.exists() {
        return Ok(direct);
    }

    Ok(unique_path_in_dir(parent, &format!("{stem}_kopis"), ext))
}

/// Şeffaf (alfa kanallı) görselleri JPEG/PDF için beyaz (#FFFFFF) zeminle birleştirir.
fn composite_rgba_on_white(img: &DynamicImage) -> RgbImage {
    let rgba = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    let mut rgb = RgbImage::new(w, h);

    for (x, y, px) in rgba.enumerate_pixels() {
        let [r, g, b, a] = px.0;
        let out = if a == 255 {
            [r, g, b]
        } else if a == 0 {
            [255, 255, 255]
        } else {
            let alpha = a as u32;
            let inv = 255 - alpha;
            [
                ((r as u32 * alpha + 255 * inv + 127) / 255) as u8,
                ((g as u32 * alpha + 255 * inv + 127) / 255) as u8,
                ((b as u32 * alpha + 255 * inv + 127) / 255) as u8,
            ]
        };
        rgb.put_pixel(x, y, image::Rgb(out));
    }

    rgb
}

/// Görseli oran bozulmadan şeffaf kare tuval içine ortalar (ICO üretimi için).
fn fit_onto_square_canvas(img: &DynamicImage, size: u32) -> RgbaImage {
    let resized = img.resize(size, size, FilterType::Lanczos3).to_rgba8();
    let (rw, rh) = resized.dimensions();
    if rw == size && rh == size {
        return resized;
    }

    let mut canvas = RgbaImage::from_pixel(size, size, image::Rgba([0, 0, 0, 0]));
    let offset_x = (size.saturating_sub(rw)) / 2;
    let offset_y = (size.saturating_sub(rh)) / 2;
    let _ = canvas.copy_from(&resized, offset_x, offset_y);
    canvas
}

fn convert_single_image_to_path(
    src: &Path,
    dst: &Path,
    ext: &str,
    jpeg_quality: u8,
    ico_multi_size: bool,
) -> Result<(), String> {
    let dyn_img =
        image::open(src).map_err(|e| format!("Görsel açılamadı ({}): {e}", src.display()))?;

    match ext {
        "png" => dyn_img
            .save_with_format(dst, ImageFormat::Png)
            .map_err(|e| format!("PNG kaydı başarısız: {e}")),
        "webp" => dyn_img
            .save_with_format(dst, ImageFormat::WebP)
            .map_err(|e| format!("WEBP kaydı başarısız: {e}")),
        "jpg" | "jpeg" => {
            let rgb = composite_rgba_on_white(&dyn_img);
            let file =
                File::create(dst).map_err(|e| format!("JPEG dosyası oluşturulamadı: {e}"))?;
            let mut writer = BufWriter::new(file);
            JpegEncoder::new_with_quality(&mut writer, jpeg_quality)
                .encode_image(&rgb)
                .map_err(|e| format!("JPEG kodlama hatası: {e}"))
        }
        "ico" => {
            let sizes: &[u32] = if ico_multi_size {
                &[16, 32, 48, 256]
            } else {
                &[256]
            };

            let mut canvases: Vec<RgbaImage> = Vec::with_capacity(sizes.len());
            for &sz in sizes {
                canvases.push(fit_onto_square_canvas(&dyn_img, sz));
            }

            let mut frames: Vec<IcoFrame<'_>> = Vec::with_capacity(canvases.len());
            for canvas in &canvases {
                let (w, h) = canvas.dimensions();
                let frame = IcoFrame::as_png(canvas.as_raw(), w, h, ExtendedColorType::Rgba8)
                    .map_err(|e| format!("ICO katmanı oluşturulamadı: {e}"))?;
                frames.push(frame);
            }

            let file = File::create(dst).map_err(|e| format!("ICO dosyası oluşturulamadı: {e}"))?;
            let writer = BufWriter::new(file);
            IcoEncoder::new(writer)
                .encode_images(&frames)
                .map_err(|e| format!("ICO kaydı başarısız: {e}"))
        }
        other => Err(format!("Desteklenmeyen hedef format: {other}")),
    }
}

fn parse_page_range(spec: &str, max_page: u32) -> Result<BTreeSet<u32>, String> {
    let mut result = BTreeSet::new();
    for token in spec.split(',') {
        let part = token.trim();
        if part.is_empty() {
            continue;
        }
        if let Some((start_s, end_s)) = part.split_once('-') {
            let start: u32 = start_s
                .trim()
                .parse()
                .map_err(|_| format!("Geçersiz sayfa numarası: '{start_s}'"))?;
            let end: u32 = end_s
                .trim()
                .parse()
                .map_err(|_| format!("Geçersiz sayfa numarası: '{end_s}'"))?;
            if start == 0 || end == 0 || start > end || end > max_page {
                return Err(format!(
                    "Geçersiz sayfa aralığı '{part}' (Belge 1..={max_page} sayfa)"
                ));
            }
            for p in start..=end {
                result.insert(p);
            }
        } else {
            let p: u32 = part
                .parse()
                .map_err(|_| format!("Geçersiz sayfa numarası: '{part}'"))?;
            if p == 0 || p > max_page {
                return Err(format!(
                    "Sayfa numarası sınır dışında: {p} (Belge 1..={max_page} sayfa)"
                ));
            }
            result.insert(p);
        }
    }

    if result.is_empty() {
        return Err("En az bir geçerli sayfa numarası girin (örn. 1-3, 5)".to_string());
    }
    Ok(result)
}

fn inherited_page_attribute(
    doc: &Document,
    page_id: ObjectId,
    key: &[u8],
) -> lopdf::Result<Option<Object>> {
    let mut current = page_id;
    let mut visited = HashSet::new();
    loop {
        if !visited.insert(current) {
            return Err(LopdfError::ReferenceCycle(current));
        }
        let node = doc.get_dictionary(current)?;
        if let Ok(value) = node.get(key) {
            match doc.dereference(value) {
                Ok((_, Object::Null)) | Err(LopdfError::ObjectNotFound(_)) => {}
                Ok(_) => return Ok(Some(value.clone())),
                Err(err) => return Err(err),
            }
        }
        match node.get(b"Parent") {
            Err(_) | Ok(Object::Null) => return Ok(None),
            Ok(parent) => current = parent.as_reference()?,
        }
    }
}

fn materialize_page_attributes(doc: &Document, page_id: ObjectId) -> lopdf::Result<Dictionary> {
    let mut page = doc.get_dictionary(page_id)?.clone();
    if let Some(media_box) = inherited_page_attribute(doc, page_id, b"MediaBox")? {
        let crop_box = inherited_page_attribute(doc, page_id, b"CropBox")?
            .unwrap_or_else(|| media_box.clone());
        page.set("MediaBox", media_box);
        page.set("CropBox", crop_box);
    }
    let resources = inherited_page_attribute(doc, page_id, b"Resources")?
        .unwrap_or_else(|| Object::Dictionary(Dictionary::new()));
    let rotation = inherited_page_attribute(doc, page_id, b"Rotate")?.unwrap_or(Object::Integer(0));
    page.set("Resources", resources);
    page.set("Rotate", rotation);
    Ok(page)
}

fn merge_pdf_documents(documents: Vec<Document>) -> Result<Document, String> {
    let mut max_id = 1u32;
    let mut documents_pages: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut documents_objects: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut merged = Document::with_version("1.5");

    for mut doc in documents {
        let page_ids: Vec<ObjectId> = doc.get_pages().into_values().collect();
        for page_id in page_ids {
            if let Ok(page) = materialize_page_attributes(&doc, page_id) {
                doc.objects.insert(page_id, Object::Dictionary(page));
            }
        }

        doc.renumber_objects_with(max_id);
        max_id = doc.max_id + 1;

        for object_id in doc.get_pages().into_values() {
            if let Ok(obj) = doc.get_object(object_id) {
                documents_pages.insert(object_id, obj.to_owned());
            }
        }
        documents_objects.extend(doc.objects);
    }

    let mut catalog_object: Option<(ObjectId, Object)> = None;
    let mut pages_object: Option<(ObjectId, Object)> = None;

    for (object_id, object) in documents_objects {
        match object.type_name().unwrap_or(b"") {
            b"Catalog" => {
                if catalog_object.is_none() {
                    catalog_object = Some((object_id, object));
                }
            }
            b"Pages" => {
                if let Ok(dict) = object.as_dict() {
                    let mut dict = dict.clone();
                    if let Some((_, ref prev_obj)) = pages_object {
                        if let Ok(old_dict) = prev_obj.as_dict() {
                            dict.extend(old_dict);
                        }
                    }
                    let keep_id = pages_object.map(|(id, _)| id).unwrap_or(object_id);
                    pages_object = Some((keep_id, Object::Dictionary(dict)));
                }
            }
            b"Page" | b"Outlines" | b"Outline" => {}
            _ => {
                merged.objects.insert(object_id, object);
            }
        }
    }

    let (pages_id, pages_obj) =
        pages_object.ok_or_else(|| "PDF sayfa kökü (Pages) bulunamadı".to_string())?;
    let (catalog_id, catalog_obj) =
        catalog_object.ok_or_else(|| "PDF katalog kökü (Catalog) bulunamadı".to_string())?;

    for (object_id, object) in &documents_pages {
        if let Ok(dict) = object.as_dict() {
            let mut dict = dict.clone();
            dict.set("Parent", pages_id);
            merged.objects.insert(*object_id, Object::Dictionary(dict));
        }
    }

    if let Ok(dict) = pages_obj.as_dict() {
        let mut dict = dict.clone();
        dict.remove(b"Parent");
        for key in ["MediaBox", "CropBox", "Resources", "Rotate"] {
            dict.remove(key.as_bytes());
        }
        dict.set("Count", documents_pages.len() as i64);
        dict.set(
            "Kids",
            documents_pages
                .into_keys()
                .map(Object::Reference)
                .collect::<Vec<_>>(),
        );
        merged.objects.insert(pages_id, Object::Dictionary(dict));
    }

    if let Ok(dict) = catalog_obj.as_dict() {
        let mut dict = dict.clone();
        dict.set("Pages", pages_id);
        dict.remove(b"Outlines");
        merged.objects.insert(catalog_id, Object::Dictionary(dict));
    }

    merged.trailer.set("Root", catalog_id);
    merged.max_id = max_id;
    Ok(merged)
}
