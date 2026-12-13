# UNI anatomy roadmap from muscle attachments to motion

Find the brachialis and predict which bone moves when the upper arm stays still. Check the prediction against three poses of elbow flexion. Human Atlas already supplies the regional view and source links. Function and Motion are proposed study steps. The owner named BodyVista, the anatomy illustration toolkit and Solid 2 as comparison sources.

## AnatoBase evidence

This roadmap and [PR #13](https://github.com/Xon333/lamina/pull/13) preserve the public findings from the AnatoBase reverse-engineering review (REA). The raw evidence has not been located. Its absence does not establish that anyone deleted it.

## What AnatoBase shows

| Study task | Public evidence | Implication for UNI |
| --- | --- | --- |
| Find the structure | Regional chapters progress from bone to muscle, function and motion. Still plates cover joint types, planes and attachment landmarks. The clavicle is one public example. [Anatomy Library](https://anatobase.com/en/pages/product-video#pv-still) | Keep the surrounding bones visible when the student selects a muscle. |
| Explain the action | One accent marks the muscle. A second can mark an attachment. Leader lines connect labels to landmarks. [Colour guide](https://anatobase.com/en/pages/story-color) | Label origin and insertion in words. Ask which bone moves when the muscle shortens. |
| Check the prediction | The shoulder-abduction example labels front, anterolateral, side and back views. The Motion Library describes links from a movement to other views and to the muscles involved. [Motion Library](https://anatobase.com/en/pages/product-motion#mv-five) | Keep the action name stable across camera views. Give the student a return link to the same muscle. |
| Study on a phone | The roadmap in [PR #13](https://github.com/Xon333/lamina/pull/13) describes two libraries side by side at 1440 px, a full-width stack with a compact menu at 390 × 844, and one focused preview. The home grid stacks at 768 px. Product photo grids also reflow at 900 px. [Home](https://anatobase.com/en/) · [Motion Library](https://anatobase.com/en/pages/product-motion) | Keep one preview and its controls readable at phone width. |

Static inspection of the public player's `playMp4` function shows that it queues clips near the viewport, pauses them outside the playback area and releases the video source farther away. UNI can defer the first motion request until the student chooses **Open motion**. [Public preview player](https://anatobase.com/pages/js/demo-player.js?v=20261110zh)

## A starting view that works today

Append this fragment to the atlas URL. It selects the right brachialis mesh within the bilateral catalogue concept. The right humerus and ulna stay in view. The camera looks from the model's anatomical right.

```text
#region=elbow&structure=FMA37667&mesh=FJ1486&side=right&layer=muscles&view=right-side
```

Open **Structures** to see the regional list. The elbow can label the brachialis, humerus and ulna on either visible side. Each label names a whole catalogue mesh. Orbit to reveal a covered surface. The selected label has first choice of space. The viewer hides a label when its mesh is covered or its name would overlap a control or another label.

Click a mesh, activate its label, or choose its list row. Keyboard users can focus a visible label or row and press Enter or Space. All three paths highlight the same mesh in its assembly. Hover shows a temporary name. **Isolate** shows the target alone.

The private UNI snapshot checked for this proposal contains the same bilateral term in an authored selection. Both of its source bindings identify an exact note heading and a physical PDF page. Build the private return link with that selection's ID and the taught concept `FMA37667`. The ID `elbow` belongs to the public region. [Scene links](course-runtime.md#stable-scene-links) · [Source returns](course-runtime.md#exact-source-return)

## Proposed pilot

### 1. Review the inspector before adding teaching content

The elbow inspector adapts Dental Scope’s label placement and the anatomy toolkit’s shared selection pattern to the existing React and Three.js viewer. Function and Motion still need reviewed teaching material. [Dental Scope labels in BodyVista](https://github.com/FreedomIntelligence/BodyVista/blob/166c94b5f80bf371cba0295467427ed8c14edddf/dental/vendor/src/engine/labels.ts) · [Anatomy interaction example](https://github.com/wheresryan22/anatomy/blob/1482e8469b0a9e0d8cc18ea2740a01423d29ae80/examples/raptor-engine/live.js)

### 2. Add Function to one existing UNI selection

Open the taught brachialis in its current region. Show the authored Slovenian label alongside Latin *m. brachialis* and English *brachialis*. Label the origin on the anterior distal humerus and the insertion on the coronoid process and tuberosity of the ulna. Use a labelled schematic for landmarks that lack a verified mesh. [University of Washington Muscle Atlas](https://rad.uw.edu/muscle-atlas/brachialis/)

> Mišica povezuje sprednjo stran nadlahtnice s podlahtnico. Ko se skrči, ob mirujoči nadlakti upogne podlaket v komolcu.

The course author should check this draft against the bound page. In **Funkcija**, reuse the term's `noteBindingIds` to show the exact SpaceO note heading and PDF page links from **Zapiski in viri**. Opening the step should preserve the current camera, region and highlight. [Course inspector](../app/course-ui.tsx) · [Source link helpers](../app/course-sources.ts)

### 3. Review one original motion study

Draw three poses with the upper arm fixed. Start near extension, bend the forearm partway, then show greater flexion. Caption the decreasing elbow angle. Label the anatomical side **right**, the movement plane **sagittal** and the camera **right lateral** in each pose. Let the student step through the poses and return to the saved muscle view. [OpenStax on flexion](https://openstax.org/books/anatomy-and-physiology-2e/pages/9-5-types-of-body-movements) · [Camera views](../app/camera-views.ts)

The content owner authors the lesson and reviews the poses. Human Atlas owns the private export, validation and display. If the inspector needs inline lesson data, extend the exporter and consumer together. Each lesson must resolve to an authored term and a registered source. A v1 snapshot without the optional lesson should still open its existing study view. [Canonical export](course-export.md) · [Course contract](../app/course.ts)

## Acceptance before expanding to another region

- At 390 × 844 and 1440 px, reach the captions, pose controls and source return without horizontal scrolling. Check that the first media request follows **Open motion** and closing it stops playback.
- Reload and Back/Forward restore the structure, side, layer, camera preset and isolation choice. An unmapped objective keeps zero selected meshes even with its context visible. [Regional browser checks](../scripts/validate-region-first-browser.mjs)
- The private inspector opens the bound note heading and PDF page. The public build opens its region chooser without course material. [Public build boundary](course-runtime.md#public-build-boundary)
- Credit the creator, license and adaptations of original or openly licensed motion art. Retain the BodyParts3D CC BY 4.0 credit. AnatoBase's standard plans restrict redistribution of its plates and photos. [BodyParts3D credits](../public/ATTRIBUTION.md) · [AnatoBase license](https://anatobase.com/en/pages/license)

Additional regions, a 3D motion rig and a shared UNI lesson format remain deferred until the owner reviews the comparison and the pilot.
