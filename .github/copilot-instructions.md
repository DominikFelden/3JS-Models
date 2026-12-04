This repository is a collection of models for 3D web games meant for Mobile.
Models are created with code and will be imported into other gaming projects.

Since models are meant for web games on mobile browsers performance is important. Models will be used to build entire fantasy worlds and they need to be optimized for that.

We are aiming for a hand drawn style and detail level similar to games like genshin impact.

All models should have some randomness on generation, they should change dimensions, shape, colors and textures. Given a seed the same models should always be created.

Also focus on writing human readable code with descriptive variable and function names and comments describing how and why things are implemented in a certain way.

No physics are implemented but every model needs to expose its geometric information so collision detection and physics can be handled there. This is done via colliders and these colliders need to match the visible geometry.
