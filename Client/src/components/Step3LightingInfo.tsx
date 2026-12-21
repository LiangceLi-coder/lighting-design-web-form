import React, { useEffect, useState } from "react";
import { useFieldArray, useFormContext, useWatch } from "react-hook-form";

import { acceptedTypes, apiUrl, fileError } from "../form";

export default function Step3LightingDesign({ onBack, onNext }) {
  const {
    register,
    control,
    trigger,
    setValue,
    getValues,
    formState: { errors },
  } = useFormContext();

  const [allProducts, setAllProducts] = useState([]);

  const [productsError, setProductsError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const uploadedFiles = useWatch({ control, name: "drawingFiles", defaultValue: undefined }) || [];
  const needsFiles = useWatch({ control, name: "needsFiles" });
  const [uploadError, setUploadError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      setProductsError("");
      try {
        const res = await fetch(apiUrl("products"), {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
        });
        const data = await res.json();
        if (controller.signal.aborted) return;
        if (res.ok && Array.isArray(data)) setAllProducts(data);
        else setProductsError(data?.message || "Products are unavailable.");
      } catch {
        if (!controller.signal.aborted) setProductsError("Could not load products.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    load();
    return () => controller.abort();
  }, [retry]);

  const submitHandler = async () => {
    const isValid = await trigger(["emergency", "control", "attachedDrawings"], { shouldFocus: true });
    if (!isValid || needsFiles || uploadError) return;
    onNext();
  };

  const { fields, append, remove } = useFieldArray({ control, name: "products" });

  const handleFileChange = (e) => {
    const selected = Array.from(e.target.files);
    e.target.value = "";
    if (!selected.length) return;
    const files = [...uploadedFiles, ...selected];
    const problem = fileError(files);
    setUploadError(problem);
    if (problem) return;
    setValue("drawingFiles", files);
    setValue("needsFiles", false);
    trigger("attachedDrawings");
  };

  const removeFile = (index) => {
    setUploadError("");
    setValue("drawingFiles", uploadedFiles.filter((_, i) => i !== index));
    trigger("attachedDrawings");
  };

  const drawingOptions = ["CAD", "Sketch", "Google Earth", "PDF", "REVIT", "None Provided"];

  return (
    <div className="form-page">
      <div className="form-panel animate-fade">
        <h2 className="section-title">Step 3 Lighting Design Requirements</h2>

        <h3 className="section-subtitle">Size of Area</h3>
        <div className="form-grid grid-3">
          <input placeholder="Length (m)" type="number" {...register("size.length")} />
          <input placeholder="Width (m)" type="number" {...register("size.width")} />
          <input placeholder="Height (m)" type="number" {...register("size.height")} />
        </div>

        <div>
          <h3 className="section-subtitle">Surface Reflectances</h3>
          <div className="form-grid grid-3">
            <input placeholder="Ceiling" {...register("reflectance.ceiling")} />
            <input placeholder="Wall" {...register("reflectance.wall")} />
            <input placeholder="Floor" {...register("reflectance.floor")} />
          </div>
        </div>

        <div>
          <label>Workplane Height</label>
          <div className="form-grid grid-2">
            {["Floor", "Desk (0.7m AFFL)", "Bench (0.9m AFFL)", "Other"].map((option) => (
              <label key={option}>
                <input type="radio" value={option} {...register("workplaneHeight")} /> {option}
              </label>
            ))}
          </div>
        </div>

        <h3 className="section-subtitle">Preferred Illuminance Level</h3>
        <div className="form-grid grid-2">
          <input placeholder="LUX" {...register("illuminance")} />
          <div>
            <label>
              Emergency Lighting <span className="badge-required">Required</span>
            </label>
            <div className="form-grid grid-2">
              <label>
                <input type="radio" value="Yes" {...register("emergency", { required: true })} />
                Yes
              </label>
              <label>
                <input type="radio" value="No" {...register("emergency", { required: true })} />
                No
              </label>
            </div>
            {errors.emergency && <p className="text-red-500 text-sm">This field is required</p>}
          </div>
        </div>

        <h3 className="section-subtitle">Preferred Luminaire Type(s) / Model(s)</h3>
        <input placeholder="Type model or series" {...register("luminaireType")} />

        <div>
          <label>Lighting Standards</label>
          <div className="form-grid grid-2">
            <label>
              <input type="radio" value="Yes" {...register("standardRequired")} /> Yes
            </label>
            <label>
              <input type="radio" value="No" {...register("standardRequired")} /> No
            </label>
          </div>
        </div>

        <div>
          <label>
            Control <span className="badge-required">Required</span>
          </label>
          <div className="form-grid grid-2">
            {["Non Dim", "Phase Cut", "Dali", "Specify Dali System onsite"].map((option) => (
              <label key={option}>
                <input type="radio" value={option} {...register("control", { required: true })} /> {option}
              </label>
            ))}
          </div>
          {errors.control && <p className="text-red-500 text-sm">This field is required</p>}
        </div>

        <div>
          <h3 className="section-subtitle">Product List</h3>
          {loading && <p role="status">Loading products...</p>}
          {productsError && (
            <div role="alert" className="form-warning">
              {productsError} You can enter an item number manually.
              <button type="button" className="btn-outline" onClick={() => setRetry((n) => n + 1)}>
                Retry loading products
              </button>
            </div>
          )}

          <datalist id="products-list">
            {allProducts.map((p) => (
              <option key={p.itemNo} value={p.itemNo}>{p.itemNo} | {p.name} | {p.status}</option>
            ))}
          </datalist>

          {fields.map((item, index) => (
            <div key={item.id} className="form-grid grid-2">
              <input
                list="products-list"
                {...register(`products.${index}.itemNo`)}
                placeholder="Type to search product..."
              />

              <button type="button" onClick={() => remove(index)} className="btn-outline">
                Remove
              </button>
            </div>
          ))}

          <button type="button" onClick={() => append({ itemNo: "" })} className="btn-outline">
            + Add Product
          </button>
        </div>

        <div>
          <label>Other Information</label>
          <textarea {...register("otherInfo")} rows={4} />
        </div>

        <div>
          <label>
            Attached Drawings <span className="badge-required">Required</span>
          </label>
          <div className="form-grid grid-3">
            {drawingOptions.map((option) => (
              <label key={option}>
                <input type="checkbox" value={option} {...register("attachedDrawings", {
                  validate: (types) => {
                    if (!types?.length) return "Select a drawing type or None Provided.";
                    if (types.includes("None Provided") && (types.length > 1 || getValues("drawingFiles")?.length)) {
                      return "None Provided cannot be combined with drawing types or uploaded files.";
                    }
                    return true;
                  },
                })} />
                {option}
              </label>
            ))}
          </div>
          {errors.attachedDrawings && (
            <p className="text-red-500 text-sm mt-1">{errors.attachedDrawings.message}</p>
          )}
        </div>

        <div>
          <label>Upload Drawing Files (up to 5 files, max 50MB each)</label>
          <div className="upload-zone">
            <input
              type="file"
              multiple
              accept={acceptedTypes}
              onChange={handleFileChange}
              className="w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-sm file:font-semibold file:bg-[#00B388] file:text-white hover:file:bg-[#00a177]"
            />
            {needsFiles && (
              <div role="alert" className="form-warning">
                Files cannot be restored after a reload. Please reattach your drawings.
                <button className="btn-outline" type="button" onClick={() => setValue("needsFiles", false)}>
                  Continue without previous files
                </button>
              </div>
            )}
            {uploadError && (
              <div role="alert" className="form-warning">
                {uploadError} No files from the last selection were added.
                <button type="button" className="btn-outline" onClick={() => setUploadError("")}>
                  Dismiss
                </button>
              </div>
            )}
            {uploadedFiles.length > 0 && (
              <ul className="mt-4 text-left">
                {uploadedFiles.map((file, index) => (
                  <li key={index} className="flex items-center justify-between py-2 border-b border-gray-200">
                    <span className="text-gray-700 text-sm">{file.name}</span>
                    <button type="button" onClick={() => removeFile(index)} className="btn-outline">
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="action-row">
          <button type="button" onClick={onBack} className="btn-outline">
            Back
          </button>
          <button type="button" onClick={submitHandler} disabled={!!needsFiles || !!uploadError} className="btn-accent">
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
