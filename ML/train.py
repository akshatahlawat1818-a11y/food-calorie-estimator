import torch
from torch import nn
from torch.utils.data import DataLoader
from torchvision import datasets, models

device = "cuda" if torch.cuda.is_available() else "cpu"
weights = models.EfficientNet_B0_Weights.DEFAULT

def load(split, shuffle=False):
    data = datasets.ImageFolder(f"data/{split}", transform=weights.transforms())
    return data, DataLoader(data, batch_size=32, shuffle=shuffle)

train_data, train_loader = load("train", shuffle=True)
_, val_loader = load("val")
_, test_loader = load("test")

# Keep the pretrained layers frozen, replace only the last layer
model = models.efficientnet_b0(weights=weights)
for p in model.features.parameters():
    p.requires_grad = False
model.classifier[1] = nn.Linear(model.classifier[1].in_features, len(train_data.classes))
model.to(device)

loss_fn = nn.CrossEntropyLoss()
optimizer = torch.optim.Adam(model.classifier.parameters(), lr=0.001)

def accuracy(loader):
    model.eval()
    correct = total = 0
    with torch.no_grad():
        for x, y in loader:
            preds = model(x.to(device)).argmax(dim=1)
            correct += (preds == y.to(device)).sum().item()
            total += len(y)
    return correct / total

best = 0
for epoch in range(10):
    model.train()
    model.features.eval()  # frozen layers stay unchanged
    for x, y in train_loader:
        optimizer.zero_grad()
        loss = loss_fn(model(x.to(device)), y.to(device))
        loss.backward()
        optimizer.step()

    score = accuracy(val_loader)
    print(f"Epoch {epoch + 1}: validation accuracy {score:.1%}")
    if score > best:
        best = score
        torch.save({"state": model.state_dict(), "classes": train_data.classes}, "model.pth")

model.load_state_dict(torch.load("model.pth")["state"])
print(f"Test accuracy: {accuracy(test_loader):.1%}")